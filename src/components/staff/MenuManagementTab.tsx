import { useState } from 'react';
import { Pencil, Plus, X } from 'lucide-react';
import { api } from '../../services/api';
import type {
  DepartmentKey,
  MenuItem,
  PriceHistoryEntry,
  StaffRole,
} from '../../types/hospitality';
import { departmentLabel, formatDateTime, formatNgn } from '../../utils/format';

export function MenuManagementTab({
  items,
  priceHistory,
  role,
  onChanged,
  onPreviewMenu,
}: {
  items: MenuItem[];
  priceHistory: PriceHistoryEntry[];
  role: StaffRole;
  onChanged: () => void;
  onPreviewMenu: (dept: DepartmentKey) => void;
}) {
  const canEdit = role === 'ADMIN' || role === 'MANAGEMENT';
  const [dept, setDept] = useState<DepartmentKey>('RESTAURANT');
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  // Add item form
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newPrep, setNewPrep] = useState('15');
  const [newFulfil, setNewFulfil] = useState('Prepared fresh to order');
  const [newImageUrl, setNewImageUrl] = useState('');

  // Edit item modal
  const [editing, setEditing] = useState<MenuItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editImageUrl, setEditImageUrl] = useState('');
  const [editPrep, setEditPrep] = useState('15');
  const [editFulfil, setEditFulfil] = useState('');

  const visible = items.filter((i) => i.department === dept);

  function openEditModal(item: MenuItem) {
    setEditing(item);
    setEditName(item.name);
    setEditCategory(item.category);
    setEditDesc(item.description);
    setEditImageUrl(item.imageUrl || '');
    setEditPrep(String(item.prepTimeMinutes || 15));
    setEditFulfil(item.fulfilmentInfo || '');
    setError('');
    setMessage('');
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setBusyId(editing.id);
    setError('');
    setMessage('');
    try {
      await api.updateMenuItem(editing.id, {
        name: editName.trim(),
        category: editCategory.trim(),
        description: editDesc.trim(),
        imageUrl: editImageUrl.trim(),
        prepTimeMinutes: Number(editPrep) || 15,
        fulfilmentInfo: editFulfil.trim(),
      });
      setMessage(`Updated details & media for ${editName.trim()}.`);
      setEditing(null);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save menu item changes.');
    } finally {
      setBusyId(null);
    }
  }

  async function savePrice(item: MenuItem) {
    const raw = priceDrafts[item.id];
    const parsed = Math.round(Number(raw));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError('Enter a valid positive price in NGN.');
      return;
    }
    setBusyId(item.id);
    setError('');
    setMessage('');
    try {
      await api.updateMenuItem(item.id, { priceNgn: parsed });
      setPriceDrafts((prev) => {
        const copy = { ...prev };
        delete copy[item.id];
        return copy;
      });
      setMessage(`Updated ${item.name} to ${formatNgn(parsed)}. Live on guest menu immediately.`);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save price.');
    } finally {
      setBusyId(null);
    }
  }

  async function toggleField(item: MenuItem, field: 'isAvailable' | 'isActive') {
    setBusyId(item.id);
    setError('');
    try {
      await api.updateMenuItem(item.id, { [field]: !item[field] });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update item.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setMessage('');
    try {
      await api.createMenuItem({
        department: dept,
        category: newCategory.trim(),
        name: newName.trim(),
        description: newDesc.trim(),
        priceNgn: Number(newPrice),
        imageUrl: newImageUrl.trim() || undefined,
        prepTimeMinutes: Number(newPrep) || 15,
        fulfilmentInfo: newFulfil.trim(),
      });
      setNewName('');
      setNewCategory('');
      setNewDesc('');
      setNewPrice('');
      setNewImageUrl('');
      setShowAdd(false);
      setMessage('Added new menu item. It is now live on the guest menu.');
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create item.');
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E3DFD6] pb-4">
        <div>
          <h2 className="font-display text-3xl font-semibold text-[#141413]">
            Menu & Price Control
          </h2>
          <p className="text-sm text-[#5A564E] mt-1">
            All sample demonstration menu items are tagged clearly. Price changes reflect immediately on guest QR menus with a full audit log.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-[#F2EFE9]">
            {(['RESTAURANT', 'BAR', 'ROOM_SERVICE'] as DepartmentKey[]).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDept(d)}
                className={`h-8 px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                  dept === d ? 'bg-white text-[#141413]' : 'text-[#5A564E] hover:text-[#141413]'
                }`}
              >
                {departmentLabel(d)}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => onPreviewMenu(dept)}
            className="h-10 px-3.5 border border-[#D8D3C9] text-xs font-semibold hover:border-[#141413]"
          >
            Preview Guest Menu
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={() => setShowAdd((v) => !v)}
              className="h-10 px-3.5 bg-[#141413] text-white text-xs font-semibold hover:bg-[#B87B1E] inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" /> Add Product
            </button>
          )}
        </div>
      </div>

      {error && <p className="text-sm text-[#A41E1E]">{error}</p>}
      {message && <p className="text-sm text-[#15613B] font-medium">{message}</p>}

      {showAdd && canEdit && (
        <form onSubmit={handleAdd} className="bg-white border border-[#141413] p-5 space-y-4">
          <h3 className="font-display text-xl font-semibold text-[#141413]">
            Add Item to {departmentLabel(dept)} (Demo)
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              required
              placeholder="Product name"
              className="h-10 px-3 border border-[#D8D3C9] text-xs"
            />
            <input
              type="text"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              required
              placeholder="Category (e.g. Grills)"
              className="h-10 px-3 border border-[#D8D3C9] text-xs"
            />
            <input
              type="number"
              value={newPrice}
              onChange={(e) => setNewPrice(e.target.value)}
              required
              min={100}
              placeholder="Price in NGN"
              className="h-10 px-3 border border-[#D8D3C9] text-xs font-mono"
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="text"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Short description"
              className="h-10 px-3 border border-[#D8D3C9] text-xs md:col-span-2"
            />
            <input
              type="number"
              value={newPrep}
              onChange={(e) => setNewPrep(e.target.value)}
              placeholder="Prep mins"
              className="h-10 px-3 border border-[#D8D3C9] text-xs font-mono"
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              type="text"
              value={newFulfil}
              onChange={(e) => setNewFulfil(e.target.value)}
              placeholder="Fulfilment information"
              className="w-full h-10 px-3 border border-[#D8D3C9] text-xs"
            />
            <input
              type="url"
              value={newImageUrl}
              onChange={(e) => setNewImageUrl(e.target.value)}
              placeholder="Photo URL (https://... or /src/assets/images/...)"
              className="w-full h-10 px-3 border border-[#D8D3C9] text-xs"
            />
          </div>
          <div className="flex gap-2">
            <button type="submit" className="h-10 px-5 bg-[#B87B1E] text-white text-xs font-semibold">
              Save Product
            </button>
            <button type="button" onClick={() => setShowAdd(false)} className="h-10 px-4 text-xs text-[#5A564E]">
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="bg-white border border-[#E3DFD6] overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[#E3DFD6] bg-[#FAFAF8] text-[#6B665D]">
              <th className="py-3 px-4 font-medium">Product</th>
              <th className="py-3 px-4 font-medium">Category</th>
              <th className="py-3 px-4 font-medium text-right">Current Price</th>
              {canEdit && <th className="py-3 px-4 font-medium">Update Price (NGN)</th>}
              <th className="py-3 px-4 font-medium">Stock</th>
              <th className="py-3 px-4 font-medium">Visibility</th>
              {canEdit && <th className="py-3 px-4 font-medium text-right">Details</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#ECE9E2]">
            {visible.map((item) => (
              <tr key={item.id} className="hover:bg-[#FAFAF8]">
                <td className="py-3 px-4">
                  <div className="flex items-center gap-3">
                    {item.imageUrl ? (
                      <img
                        src={item.imageUrl}
                        alt={item.name}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 object-cover border border-[#E3DFD6] shrink-0 bg-[#F2EFE9]"
                      />
                    ) : (
                      <div className="w-10 h-10 border border-[#E3DFD6] bg-[#F4F2EE] shrink-0 flex items-center justify-center text-[10px] font-mono text-[#8E5B0E]">
                        TGH
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="font-semibold text-[#141413]">{item.name}</p>
                      <p className="text-[11px] text-[#6B665D] max-w-xs truncate">{item.description}</p>
                    </div>
                  </div>
                </td>
                <td className="py-3 px-4 text-[#4A463F] whitespace-nowrap">{item.category}</td>
                <td className="py-3 px-4 text-right font-mono font-medium text-[#141413] tabular-nums whitespace-nowrap">
                  {formatNgn(item.priceNgn)}
                </td>
                {canEdit && (
                  <td className="py-3 px-4 whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <input
                        type="number"
                        min={100}
                        value={priceDrafts[item.id] ?? ''}
                        placeholder={String(item.priceNgn)}
                        onChange={(e) =>
                          setPriceDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                        }
                        aria-label={`New price for ${item.name}`}
                        className="w-24 h-8 px-2 border border-[#D8D3C9] font-mono tabular-nums"
                      />
                      <button
                        type="button"
                        disabled={busyId === item.id || !priceDrafts[item.id]}
                        onClick={() => void savePrice(item)}
                        className="h-8 px-2.5 bg-[#141413] text-white font-medium disabled:opacity-40 hover:bg-[#B87B1E]"
                      >
                        Save
                      </button>
                    </div>
                  </td>
                )}
                <td className="py-3 px-4 whitespace-nowrap">
                  {canEdit ? (
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => void toggleField(item, 'isAvailable')}
                      className={`h-8 px-2.5 border text-xs font-medium ${
                        item.isAvailable
                          ? 'border-[#CBE0D3] text-[#15613B]'
                          : 'border-[#E9CACA] text-[#A41E1E]'
                      }`}
                    >
                      {item.isAvailable ? 'In Stock' : 'Out of Stock'}
                    </button>
                  ) : (
                    <span className={item.isAvailable ? 'text-[#15613B]' : 'text-[#A41E1E]'}>
                      {item.isAvailable ? 'In Stock' : 'Out of Stock'}
                    </span>
                  )}
                </td>
                <td className="py-3 px-4 whitespace-nowrap">
                  {canEdit ? (
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => void toggleField(item, 'isActive')}
                      className={`h-8 px-2.5 border text-xs font-medium ${
                        item.isActive
                          ? 'border-[#D8D3C9] text-[#141413]'
                          : 'border-[#E9CACA] text-[#A41E1E]'
                      }`}
                    >
                      {item.isActive ? 'Active' : 'Hidden'}
                    </button>
                  ) : (
                    <span>{item.isActive ? 'Active' : 'Hidden'}</span>
                  )}
                </td>
                {canEdit && (
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => openEditModal(item)}
                      className="h-8 px-2.5 border border-[#D8D3C9] hover:border-[#141413] inline-flex items-center gap-1 text-xs font-medium"
                    >
                      <Pencil className="w-3 h-3" /> Edit
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Edit Product Modal */}
      {editing && canEdit && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="bg-white border border-[#141413] w-full max-w-lg p-6 space-y-4 max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between border-b border-[#E3DFD6] pb-3">
              <div>
                <p className="text-xs text-[#8E5B0E] font-medium">{departmentLabel(editing.department)}</p>
                <h3 className="font-display text-2xl font-semibold text-[#141413]">
                  Edit Item Details & Photo
                </h3>
              </div>
              <button type="button" onClick={() => setEditing(null)} aria-label="Close item editor">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-[#5A564E] font-medium">Product Name</span>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full h-10 px-3 border border-[#D8D3C9]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#5A564E] font-medium">Category</span>
                <input
                  type="text"
                  required
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  className="w-full h-10 px-3 border border-[#D8D3C9]"
                />
              </label>
            </div>

            <label className="block space-y-1 text-xs">
              <span className="text-[#5A564E] font-medium">Description</span>
              <textarea
                rows={3}
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
                className="w-full p-3 border border-[#D8D3C9] text-xs"
              />
            </label>

            <label className="block space-y-1 text-xs">
              <span className="text-[#5A564E] font-medium">Photo URL (https:// or /src/assets/images/…)</span>
              <input
                type="text"
                value={editImageUrl}
                onChange={(e) => setEditImageUrl(e.target.value)}
                placeholder="Leave blank to use luxury CSS plate fallback"
                className="w-full h-10 px-3 border border-[#D8D3C9] text-xs"
              />
            </label>

            {editImageUrl.trim() && (
              <div className="border border-[#E3DFD6] overflow-hidden bg-[#1A1917] max-h-40">
                <img
                  src={editImageUrl.trim()}
                  alt={editName}
                  referrerPolicy="no-referrer"
                  className="w-full h-36 object-cover"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-[#5A564E] font-medium">Prep Time (mins)</span>
                <input
                  type="number"
                  min={1}
                  value={editPrep}
                  onChange={(e) => setEditPrep(e.target.value)}
                  className="w-full h-10 px-3 border border-[#D8D3C9] font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#5A564E] font-medium">Fulfilment Info</span>
                <input
                  type="text"
                  value={editFulfil}
                  onChange={(e) => setEditFulfil(e.target.value)}
                  className="w-full h-10 px-3 border border-[#D8D3C9]"
                />
              </label>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="submit"
                disabled={busyId === editing.id}
                className="h-10 px-5 bg-[#141413] text-white text-xs font-semibold hover:bg-[#B87B1E] disabled:opacity-50"
              >
                Save Changes
              </button>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="h-10 px-4 border border-[#D8D3C9] text-xs font-medium"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Price-Change Audit History */}
      <div className="space-y-3">
        <h3 className="font-display text-2xl font-semibold text-[#141413]">
          Price-Change Audit History
        </h3>
        {priceHistory.length === 0 ? (
          <p className="text-xs text-[#6B665D] bg-white border border-[#E3DFD6] p-5">
            No price changes recorded yet. Update any room category rate or menu price above to record an audit entry.
          </p>
        ) : (
          <div className="bg-white border border-[#E3DFD6] overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E3DFD6] bg-[#FAFAF8] text-[#6B665D]">
                  <th className="py-2.5 px-4 font-medium">Date</th>
                  <th className="py-2.5 px-4 font-medium">Item / Category</th>
                  <th className="py-2.5 px-4 font-medium text-right">Old Price</th>
                  <th className="py-2.5 px-4 font-medium text-right">New Price</th>
                  <th className="py-2.5 px-4 font-medium">Staff Member</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECE9E2]">
                {priceHistory.map((h) => (
                  <tr key={h.id}>
                    <td className="py-2.5 px-4 font-mono text-[#5A564E] whitespace-nowrap">
                      {formatDateTime(h.createdAt)}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-[#141413]">{h.targetName}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#6B665D]">
                      {formatNgn(h.oldPrice)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-[#15613B]">
                      {formatNgn(h.newPrice)}
                    </td>
                    <td className="py-2.5 px-4 text-[#4A463F]">
                      {h.staffName} · {h.staffRole}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
