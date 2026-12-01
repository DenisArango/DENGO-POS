import { useState, useEffect, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Package, X, Save, Upload, Tag, DollarSign,
  Barcode, Ruler, Plus, Trash2, CheckCircle
} from 'lucide-react'
import { toast } from 'sonner'
import { api } from '../../lib/api'
import { compressImageDataUrl } from '../../lib/imageCompress'
import { useAuthStore } from '../../store'

/** Máximos de la variación (iguales a la base: PRODUCT_VARIATIONS.NAME y .BARCODE). */
const VARIATION_NAME_MAX = 500
const VARIATION_CODE_MAX = 50

interface ProductModalProps {
  isOpen: boolean
  onClose: () => void
  onSave: (product: any) => void
  onCategoryCreated?: (cat: { id: string; name: string }) => void
  editingProduct?: any
  mode?: 'create' | 'edit' | 'duplicate'
  categories?: { id: string; name: string; color?: string }[]
  units?: { id: string; name: string; abbreviation: string; type: string }[]
  // Defaults true so existing call sites (that don't pass it) keep working —
  // the backend strips price fields server-side regardless, this is UX only.
  canEditPrice?: boolean
}

interface ProductFormData {
  barcode: string
  sku: string
  brand: string
  productName: string
  attributes: { name: string; value: string }[]
  category: string
  baseUnit: string
  basePrice: number
  cost: number
  minStock: number
  // null = no ceiling: never flagged as sobrestock.
  maxStock: number | null
  variations: {
    id?: string
    name: string
    barcode: string
    conversionFactor: number
    price: number
    isDefault: boolean
  }[]
}

const productTemplates: { [key: string]: string[] } = {
  'Bebidas': ['Capacidad', 'Sabor'],
  'Snacks': ['Peso', 'Sabor'],
  'Papelería': ['Hojas', 'Tipo'],
  'Telas y Mercería': ['Material', 'Color', 'Ancho'],
}

export default function ProductModal({
  isOpen,
  onClose,
  onSave,
  onCategoryCreated,
  editingProduct,
  mode = 'create',
  categories = [],
  units = [],
  canEditPrice = true,
}: ProductModalProps) {
  // Categories are structural (every product hangs off one) — creating a
  // new one is admin-only regardless of a custom role's granted
  // permissions, matching the backend's own hardcoded check on POST
  // /api/categories.
  const isAdmin = useAuthStore(s => s.user?.role === 'ADMIN')
  const [formData, setFormData] = useState<ProductFormData>({
    barcode: '',
    sku: '',
    brand: '',
    productName: '',
    attributes: [],
    category: '',
    baseUnit: '',
    basePrice: 0,
    cost: 0,
    minStock: 10,
    maxStock: null,
    variations: []
  })
  const [productImage, setProductImage] = useState<string | null>(null)
  // Draft text for the numeric fields below (stock mínimo, precio, costo,
  // factor/precio de cada variación) while being edited — same pattern as
  // POS.tsx/Purchases.tsx/Transfers.tsx: plain text inputs (not
  // type="number"), so there's no native spinner and no forced "01" when
  // overtyping a starting value; committed to formData only on blur/Enter.
  // Keyed 'minStock' | 'basePrice' | 'cost' | `v${index}-factor` | `v${index}-price`.
  const [numDrafts, setNumDrafts] = useState<Record<string, string>>({})
  const commitNumDraft = (key: string, onValid: (n: number) => void) => {
    const str = numDrafts[key]
    if (str !== undefined) {
      const n = parseFloat(str)
      if (!isNaN(n)) onValid(n)
      setNumDrafts(prev => { const next = { ...prev }; delete next[key]; return next })
    }
  }
  // Category autocomplete — catInputValue is always what's shown in the text input
  const [catInputValue, setCatInputValue] = useState('')
  const [catSearch, setCatSearch] = useState('')
  const [showCatDropdown, setShowCatDropdown] = useState(false)
  const [creatingCat, setCreatingCat] = useState(false)
  const catRef = useRef<HTMLDivElement>(null)
  // Alternate barcodes (only relevant for existing products in edit mode)
  const [altBarcodes, setAltBarcodes] = useState<{ id: string; barcode: string; description?: string }[]>([])
  const [newBarcode, setNewBarcode] = useState('')
  const [newBarcodeDesc, setNewBarcodeDesc] = useState('')
  const [loadingBarcodes, setLoadingBarcodes] = useState(false)

  useEffect(() => {
    if (editingProduct?.id && mode === 'edit') {
      setLoadingBarcodes(true)
      api.get<any[]>(`/api/products/${editingProduct.id}/barcodes`)
        .then(data => setAltBarcodes(data ?? []))
        .catch(() => setAltBarcodes([]))
        .finally(() => setLoadingBarcodes(false))
    } else {
      setAltBarcodes([])
    }
  }, [editingProduct?.id, mode])

  useEffect(() => {
    // Sync category input value when editing product changes
    if (editingProduct && (mode === 'edit' || mode === 'duplicate')) {
      setCatInputValue(editingProduct.category ?? '')
    } else if (!editingProduct) {
      setCatInputValue('')
    }
  }, [editingProduct, mode])

  useEffect(() => {
    if (editingProduct && (mode === 'edit' || mode === 'duplicate')) {
      const resolvedName = editingProduct.productName ?? editingProduct.fullName ?? editingProduct.name ?? ''
      setFormData({
        barcode: mode === 'duplicate' ? '' : (editingProduct.barcode ?? ''),
        sku: mode === 'duplicate' ? '' : (editingProduct.sku ?? ''),
        brand: editingProduct.brand ?? '',
        productName: mode === 'duplicate' ? resolvedName + ' (Copia)' : resolvedName,
        attributes: Object.entries(editingProduct.attributes || {}).map(([name, value]) => ({
          name,
          value: value as string
        })),
        category: editingProduct.category ?? '',
        baseUnit: editingProduct.baseUnit ?? '',
        basePrice: Number(editingProduct.basePrice ?? 0),
        cost: Number(editingProduct.cost ?? 0),
        minStock: Number(editingProduct.minStock ?? 0),
        maxStock: editingProduct.maxStock != null ? Number(editingProduct.maxStock) : null,
        variations: (editingProduct.variations || [])
          .filter((v: any) => !v.isDefault)
          .map((v: any) => ({
            // Only kept in edit mode — duplicate must create brand-new
            // variation rows, never reuse the original's ids.
            ...(mode === 'edit' ? { id: v.id } : {}),
            name: v.name ?? '',
            barcode: mode === 'duplicate' ? '' : (v.barcode ?? ''),
            conversionFactor: Number(v.conversionFactor ?? 1),
            price: Number(v.price ?? 0),
            isDefault: false
          }))
      })
      setProductImage(editingProduct.imageUrl || null)
    }
  }, [editingProduct, mode])

  const handleCategoryChange = (category: string) => {
    setFormData(prev => ({
      ...prev,
      category,
      attributes: productTemplates[category]?.map(name => ({ name, value: '' })) || []
    }))
  }

  const processImageFile = (file: Blob) => {
    if (!file.type.startsWith('image/')) {
      toast.error('El archivo debe ser una imagen')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('La imagen no debe superar 5MB')
      return
    }
    const reader = new FileReader()
    reader.onloadend = async () => {
      try {
        setProductImage(await compressImageDataUrl(reader.result as string))
      } catch {
        toast.error('Error al procesar la imagen — intenta con otra')
      }
    }
    reader.onerror = () => toast.error('Error al leer la imagen — intenta de nuevo')
    reader.readAsDataURL(file)
  }

  // Same validation as processImageFile, but for an image that's already a
  // data: URL (see the HTML-clipboard fallback below) — no FileReader needed,
  // it's already the string productImage wants, just still needs compressing.
  const processImageDataUrl = async (dataUrl: string) => {
    const approxBytes = dataUrl.length * 0.75 // base64 → ~3/4 the decoded size
    if (approxBytes > 5 * 1024 * 1024) {
      toast.error('La imagen no debe superar 5MB')
      return
    }
    try {
      setProductImage(await compressImageDataUrl(dataUrl))
    } catch {
      toast.error('Error al procesar la imagen — intenta con otra')
    }
  }

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) processImageFile(file)
  }

  // A direct "Pegar imagen" button using the modern Async Clipboard API
  // (navigator.clipboard.read()) — more reliable for image data than the
  // passive `paste` event's clipboardData.items below, which in practice
  // some browser/source combinations (ej. copying from Excel) just don't
  // populate the same way. This needs a user gesture (the click itself
  // provides it) and only works on Chromium-based browsers (Chrome, Edge,
  // Brave) — Firefox doesn't support reading images this way yet.
  const handlePasteButtonClick = async () => {
    if (!navigator.clipboard?.read) {
      toast.error('Tu navegador no soporta pegar imágenes así — usa Ctrl+V sobre el recuadro, o sube el archivo.')
      return
    }
    try {
      const items = await navigator.clipboard.read()
      for (const item of items) {
        const imageType = item.types.find(t => t.startsWith('image/'))
        if (imageType) {
          const blob = await item.getType(imageType)
          processImageFile(blob)
          return
        }
      }
      toast.error(`No hay una imagen en el portapapeles (tipos: ${items.flatMap(i => i.types).join(', ') || 'ninguno'})`)
    } catch (err) {
      toast.error(err instanceof Error && err.name === 'NotAllowedError'
        ? 'El navegador bloqueó el acceso al portapapeles — vuelve a intentar el clic'
        : 'No se pudo leer el portapapeles')
    }
  }

  // Lets the user paste an image (Ctrl+V) straight from the clipboard instead
  // of always needing to pick a file — listens on the whole window while the
  // modal is open so it works regardless of which field currently has focus.
  useEffect(() => {
    if (!isOpen) return
    const handleWindowPaste = (e: ClipboardEvent) => {
      const dt = e.clipboardData
      if (!dt) return
      const isTextField = document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'TEXTAREA'

      // 1. A direct image item — any image/* subtype (png, bmp, jpeg...),
      // not just the ones a given browser happens to rasterize as PNG.
      for (const item of Array.from(dt.items)) {
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const file = item.getAsFile()
          if (file) { e.preventDefault(); processImageFile(file); return }
        }
      }

      const html = dt.getData('text/html')
      // 2. Embedded as a base64 <img> inside the HTML representation — how
      // Excel/Office most often carries a copied picture.
      const dataUrlMatch = html?.match(/<img[^>]+src=["']?(data:image\/[^"'\s>]+)/i)
      if (dataUrlMatch) { e.preventDefault(); processImageDataUrl(dataUrlMatch[1]); return }

      // Only treat this as a failed image-paste attempt outside a normal
      // text field — otherwise every plain-text paste into the name/SKU/etc.
      // fields would trigger this and show a confusing "no image" toast.
      if (isTextField) return

      // 3. A real src Excel put there that isn't a data: URI (ej. a local
      // file:// path or an http(s) image reference) — can't be read from
      // here (the browser blocks it for file://, and fetching an http(s)
      // one would need its own CORS handling), but at least say so instead
      // of silently doing nothing.
      const srcMatch = html?.match(/<img[^>]+src=["']?([^"'\s>]+)/i)
      if (srcMatch) {
        toast.error('La imagen copiada no se puede leer directamente (no viene como datos embebidos) — guárdala como archivo y súbela con el botón.')
        return
      }

      // 4. Nothing usable found at all — report exactly what WAS on the
      // clipboard so this is diagnosable instead of a silent no-op.
      const types = Array.from(dt.items).map(i => `${i.kind}:${i.type}`).join(', ')
      toast.error(`No se encontró una imagen en lo copiado (tipos: ${types || 'ninguno'}). En Excel, da clic derecho sobre la imagen misma (no la celda) y "Copiar".`)
    }
    window.addEventListener('paste', handleWindowPaste)
    return () => window.removeEventListener('paste', handleWindowPaste)
  }, [isOpen])

  const handleAddAltBarcode = async () => {
    if (!newBarcode.trim()) return
    if (!editingProduct?.id) {
      toast.error('Guarda el producto primero para agregar códigos alternos')
      return
    }
    try {
      const rec = await api.post<any>(`/api/products/${editingProduct.id}/barcodes`, {
        barcode: newBarcode.trim(),
        description: newBarcodeDesc.trim() || undefined,
      })
      setAltBarcodes(prev => [...prev, rec])
      setNewBarcode('')
      setNewBarcodeDesc('')
      toast.success('Código de barras agregado')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al agregar código')
    }
  }

  const handleRemoveAltBarcode = async (barcodeId: string) => {
    if (!editingProduct?.id) return
    try {
      await api.delete(`/api/products/${editingProduct.id}/barcodes/${barcodeId}`)
      setAltBarcodes(prev => prev.filter(b => b.id !== barcodeId))
      toast.success('Código eliminado')
    } catch {
      toast.error('Error al eliminar código')
    }
  }

  const filteredCategories = categories.filter(c =>
    !catInputValue || c.name.toLowerCase().includes(catInputValue.toLowerCase())
  )

  const handleSelectCategory = (name: string) => {
    handleCategoryChange(name)
    setCatInputValue(name)
    setCatSearch('')
    setShowCatDropdown(false)
  }

  const handleCreateCategory = async () => {
    const name = catInputValue.trim()
    if (!name) return
    setCreatingCat(true)
    try {
      const cat = await api.post<any>('/api/categories', { name })
      handleCategoryChange(name)
      setCatInputValue(name)
      setCatSearch('')
      setShowCatDropdown(false)
      onCategoryCreated?.(cat)
      toast.success(`Categoría "${name}" creada`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al crear categoría')
    } finally { setCreatingCat(false) }
  }

  const handleAddVariation = () => {
    setFormData(prev => ({
      ...prev,
      variations: [
        ...prev.variations,
        { name: '', barcode: '', conversionFactor: 1, price: 0, isDefault: false }
      ]
    }))
  }

  const handleSave = () => {
    if (!formData.barcode || !formData.productName || !formData.category || !formData.baseUnit) {
      toast.error('Complete los campos obligatorios (código, nombre, categoría y unidad)')
      return
    }

    const fullName = [
      formData.brand,
      formData.productName,
      ...formData.attributes.map(attr => attr.value).filter(Boolean)
    ].filter(Boolean).join(' ')

    const selectedCategory = categories.find(c => c.name === formData.category)
    const selectedUnit = units.find(u => u.name === formData.baseUnit || u.abbreviation === formData.baseUnit)

    // A factor/price still being typed (committed only on blur) must not be
    // lost if Guardar is reached without leaving the field.
    const variations = formData.variations.map((v, i) => {
      const f = parseFloat(numDrafts[`v${i}-factor`] ?? '')
      const pr = parseFloat(numDrafts[`v${i}-price`] ?? '')
      return {
        ...v,
        ...(isNaN(f) ? {} : { conversionFactor: Math.max(0, f) }),
        ...(isNaN(pr) ? {} : { price: Math.max(0, pr) }),
      }
    })
    const badFactor = variations.find(v => !(Number(v.conversionFactor) > 0))
    if (badFactor) {
      toast.error(`La presentación "${badFactor.name || 'sin nombre'}" necesita cuántas unidades base trae (factor mayor que 0)`)
      return
    }
    // Factor 1 = the presentation IS one base unit: selling it takes 1 off
    // stock. A "Resma 500 hojas" or "Caja x12" saved like that sells as the
    // base — the usual cause of "la variación se vende como unidad".
    const factorOne = variations.filter(v => Number(v.conversionFactor) === 1)
    if (factorOne.length > 0 && !window.confirm(
      `${factorOne.map(v => `"${v.name || 'sin nombre'}"`).join(', ')} tiene factor 1: al venderla se descuenta solo 1 ${formData.baseUnit || 'unidad'} del inventario.

` +
      `Si trae varias unidades (ej. caja de 12), cancela y escribe cuántas en "Factor".

¿Guardar así?`
    )) return

    const productData = {
      ...formData,
      variations,
      fullName,
      imageUrl: productImage,
      id: editingProduct?.id || Date.now().toString(),
      categoryId: selectedCategory?.id,
      baseUnitId: selectedUnit?.id,
    }

    onSave(productData)
    handleClose()
  }

  const handleClose = () => {
    setFormData({
      barcode: '',
      sku: '',
      brand: '',
      productName: '',
      attributes: [],
      category: '',
      baseUnit: '',
      basePrice: 0,
      cost: 0,
      minStock: 10,
      maxStock: null,
      variations: []
    })
    setProductImage(null)
    setCatInputValue('')
    setCatSearch('')
    onClose()
  }

  const getModalTitle = () => {
    switch (mode) {
      case 'edit':
        return 'Editar Producto'
      case 'duplicate':
        return 'Duplicar Producto'
      default:
        return 'Nuevo Producto'
    }
  }

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 bg-gray-950/40 backdrop-blur-[2px] flex items-center justify-center p-4 z-[9999]"
          onClick={handleClose}
        >
          <motion.div
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.9, opacity: 0 }}
            className="bg-white rounded-lg max-w-4xl w-full max-h-[92vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-6 pt-6 pb-4 border-b flex-shrink-0">
              <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2">
                <Package size={24} />
                {getModalTitle()}
              </h2>
              <button
                onClick={handleClose}
                className="text-gray-400 hover:text-gray-600"
              >
                <X size={24} />
              </button>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto px-6 py-4">
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Left column - Basic info */}
                <div className="lg:col-span-2 space-y-6">
                  <div>
                    <h3 className="font-medium text-gray-700 flex items-center gap-2 mb-4">
                      <Tag size={18} />
                      Información Básica
                    </h3>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="label">Código de Barras *</label>
                        <div className="relative">
                          <input
                            type="text"
                            value={formData.barcode}
                            onChange={(e) => setFormData(prev => ({ ...prev, barcode: e.target.value }))}
                            className="input pl-10"
                            placeholder="7501234567890"
                          />
                          <Barcode className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={18} />
                        </div>
                      </div>

                      <div>
                        <label className="label">SKU (Código Interno)</label>
                        <input
                          type="text"
                          value={formData.sku}
                          onChange={(e) => setFormData(prev => ({ ...prev, sku: e.target.value }))}
                          className="input"
                          placeholder="BEB-001"
                        />
                      </div>

                      <div className="relative" ref={catRef}>
                        <label className="label">Categoría *</label>
                        <input
                          type="text"
                          value={catInputValue}
                          onChange={e => { setCatInputValue(e.target.value); setCatSearch(e.target.value); setShowCatDropdown(true) }}
                          onFocus={() => setShowCatDropdown(true)}
                          onBlur={() => setTimeout(() => setShowCatDropdown(false), 150)}
                          onKeyDown={e => {
                            if (e.key !== 'Enter') return
                            e.preventDefault()
                            const typed = catInputValue.trim()
                            if (!typed) return
                            const exact = filteredCategories.find(c => c.name.toLowerCase() === typed.toLowerCase())
                            if (exact) handleSelectCategory(exact.name)
                            else if (isAdmin && !creatingCat) handleCreateCategory()
                          }}
                          className="input w-full"
                          placeholder="Buscar o crear categoría..."
                          autoComplete="off"
                        />
                        {showCatDropdown && (
                          <div className="absolute z-50 top-full left-0 right-0 mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-48 overflow-y-auto">
                            {filteredCategories.map(cat => (
                              <button key={cat.id} type="button" onMouseDown={() => handleSelectCategory(cat.name)}
                                className="w-full text-left px-3 py-2 text-sm hover:bg-primary-50 hover:text-primary-700 transition-colors">
                                {cat.name}
                              </button>
                            ))}
                            {isAdmin && catSearch.trim() && !filteredCategories.find(c => c.name.toLowerCase() === catSearch.toLowerCase()) && (
                              <button type="button" onMouseDown={handleCreateCategory} disabled={creatingCat}
                                className="w-full text-left px-3 py-2 text-sm text-primary-600 hover:bg-primary-50 font-medium border-t border-gray-100 flex items-center gap-2 disabled:opacity-50">
                                <Plus size={14} /> {creatingCat ? 'Creando...' : `Crear "${catSearch.trim()}"`}
                              </button>
                            )}
                            {filteredCategories.length === 0 && !catSearch.trim() && (
                              <p className="px-3 py-2 text-xs text-gray-400">Escribe para buscar o crear...</p>
                            )}
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="label">Marca</label>
                        <input
                          type="text"
                          value={formData.brand}
                          onChange={(e) => setFormData(prev => ({ ...prev, brand: e.target.value }))}
                          className="input"
                          placeholder="Coca Cola"
                        />
                      </div>

                      <div className="md:col-span-2">
                        <label className="label">Nombre del Producto *</label>
                        <input
                          type="text"
                          value={formData.productName}
                          onChange={(e) => setFormData(prev => ({ ...prev, productName: e.target.value }))}
                          className="input"
                          placeholder="Original"
                        />
                      </div>
                    </div>

                    {/* Dynamic attributes */}
                    {formData.attributes.length > 0 && (
                      <div className="mt-4">
                        <h4 className="text-sm font-medium text-gray-700 mb-3">Atributos</h4>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {formData.attributes.map((attr, index) => (
                            <div key={attr.name}>
                              <label className="label">{attr.name}</label>
                              <input
                                type="text"
                                value={attr.value}
                                onChange={(e) => {
                                  const newAttrs = [...formData.attributes]
                                  newAttrs[index].value = e.target.value
                                  setFormData(prev => ({ ...prev, attributes: newAttrs }))
                                }}
                                className="input"
                                placeholder={`Ingrese ${attr.name.toLowerCase()}`}
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Name preview */}
                    <div className="bg-blue-50 p-3 rounded-lg mt-4">
                      <p className="text-xs text-blue-600 mb-1">Vista previa del nombre:</p>
                      <p className="font-medium text-blue-900">
                        {[
                          formData.brand,
                          formData.productName,
                          ...formData.attributes.map(attr => attr.value).filter(Boolean)
                        ].filter(Boolean).join(' ') || 'Nombre del producto...'}
                      </p>
                    </div>
                  </div>

                  {/* Prices and units */}
                  <div>
                    <h3 className="font-medium text-gray-700 flex items-center gap-2 mb-4">
                      <DollarSign size={18} />
                      Precios y Unidades
                    </h3>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="label">Unidad Base *</label>
                        <select
                          value={formData.baseUnit}
                          onChange={(e) => setFormData(prev => ({ ...prev, baseUnit: e.target.value }))}
                          className="input"
                        >
                          <option value="">Seleccionar unidad</option>
                          {units.map((unit: { id: string; name: string; abbreviation: string }) => (
                            <option key={unit.id} value={unit.name}>
                              {unit.name} ({unit.abbreviation})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="label">Stock Mínimo</label>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={numDrafts.minStock ?? (formData.minStock === 0 ? '' : String(formData.minStock))}
                          onChange={(e) => setNumDrafts(prev => ({ ...prev, minStock: e.target.value }))}
                          onFocus={(e) => e.target.select()}
                          onBlur={() => commitNumDraft('minStock', n => setFormData(prev => ({ ...prev, minStock: Math.max(0, Math.round(n)) })))}
                          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
                          className="input"
                          placeholder="10"
                        />
                      </div>

                      <div>
                        <label className="label">Stock Máximo</label>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={numDrafts.maxStock ?? (formData.maxStock == null ? '' : String(formData.maxStock))}
                          onChange={(e) => setNumDrafts(prev => ({ ...prev, maxStock: e.target.value }))}
                          onFocus={(e) => e.target.select()}
                          onBlur={() => {
                            const str = numDrafts.maxStock
                            if (str === undefined) return
                            const n = parseFloat(str)
                            // Empty (or 0) clears the ceiling.
                            setFormData(prev => ({ ...prev, maxStock: !str.trim() || isNaN(n) || n <= 0 ? null : Math.round(n) }))
                            setNumDrafts(prev => { const next = { ...prev }; delete next.maxStock; return next })
                          }}
                          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
                          className="input"
                          placeholder="Sin máximo"
                        />
                        {formData.maxStock != null && formData.maxStock <= formData.minStock && (
                          <p className="text-xs text-amber-600 mt-1">El máximo debería ser mayor que el mínimo</p>
                        )}
                        <p className="text-xs text-gray-400 mt-1">Vacío = no se marca como sobrestock</p>
                      </div>

                      <div>
                        <label className="label">Precio Base *</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={numDrafts.basePrice ?? (formData.basePrice === 0 ? '' : String(formData.basePrice))}
                          onChange={(e) => setNumDrafts(prev => ({ ...prev, basePrice: e.target.value }))}
                          onFocus={(e) => e.target.select()}
                          onBlur={() => commitNumDraft('basePrice', n => setFormData(prev => ({ ...prev, basePrice: Math.max(0, n) })))}
                          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
                          className="input disabled:bg-gray-50 disabled:text-gray-400"
                          placeholder="0.00"
                          disabled={!canEditPrice}
                        />
                      </div>

                      <div>
                        <label className="label">Costo *</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={numDrafts.cost ?? (formData.cost === 0 ? '' : String(formData.cost))}
                          onChange={(e) => setNumDrafts(prev => ({ ...prev, cost: e.target.value }))}
                          onFocus={(e) => e.target.select()}
                          onBlur={() => commitNumDraft('cost', n => setFormData(prev => ({ ...prev, cost: Math.max(0, n) })))}
                          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
                          className="input disabled:bg-gray-50 disabled:text-gray-400"
                          placeholder="0.00"
                          disabled={!canEditPrice}
                        />
                      </div>
                    </div>
                    {!canEditPrice && (
                      <p className="text-xs text-gray-400 -mt-2">No tienes permiso para editar precios o costos.</p>
                    )}

                    {/* Profit margin */}
                    {formData.basePrice > 0 && formData.cost > 0 && (
                      <div className="bg-green-50 p-3 rounded-lg mt-4">
                        <div className="flex justify-between items-center">
                          <div>
                            <p className="text-xs text-green-600">Margen de ganancia:</p>
                            <p className="font-medium text-green-900">
                              {((formData.basePrice - formData.cost) / formData.cost * 100).toFixed(2)}%
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-green-600">Ganancia por unidad:</p>
                            <p className="font-medium text-green-900">
                              Q{(formData.basePrice - formData.cost).toFixed(2)}
                            </p>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Right column - Image */}
                <div>
                  <h3 className="font-medium text-gray-700 flex items-center gap-2 mb-4">
                    <Upload size={18} />
                    Imagen del Producto
                  </h3>

                  <div className="space-y-4">
                    <div className="border-2 border-dashed border-gray-300 rounded-lg p-4">
                      {productImage ? (
                        <div className="relative">
                          <img
                            src={productImage}
                            alt="Producto"
                            className="w-full h-48 object-cover rounded-lg"
                          />
                          <button
                            onClick={() => setProductImage(null)}
                            className="absolute top-2 right-2 bg-red-500 text-white p-1 rounded-full hover:bg-red-600"
                          >
                            <X size={16} />
                          </button>
                        </div>
                      ) : (
                        <label className="cursor-pointer block">
                          <div className="flex flex-col items-center justify-center h-48">
                            <Upload size={48} className="text-gray-400 mb-2" />
                            <p className="text-sm text-gray-600">Click para subir imagen</p>
                            <p className="text-xs text-gray-500 mt-1">o pega una imagen copiada con Ctrl+V</p>
                            <p className="text-xs text-gray-500 mt-1">JPG, PNG hasta 5MB</p>
                          </div>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={handleImageUpload}
                            className="hidden"
                          />
                        </label>
                      )}
                    </div>
                    {!productImage && (
                      <button
                        type="button"
                        onClick={handlePasteButtonClick}
                        className="btn-outline btn-sm w-full"
                      >
                        Pegar imagen del portapapeles
                      </button>
                    )}

                    <div className="text-xs text-gray-500 space-y-1">
                      <p>• Imagen cuadrada recomendada</p>
                      <p>• Mínimo 500x500 píxeles</p>
                      <p>• Fondo blanco preferible</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Variations */}
              <div className="mt-6 pt-6 border-t">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-medium text-gray-700 flex items-center gap-2">
                    <Ruler size={18} />
                    Variaciones y Presentaciones
                  </h3>
                  <button
                    onClick={handleAddVariation}
                    className="btn-outline btn-sm flex items-center gap-2"
                  >
                    <Plus size={16} />
                    Agregar Variación
                  </button>
                </div>

                <div className="space-y-3">
                  {/* Base variation */}
                  <div className="bg-gray-50 p-4 rounded-lg">
                    <div className="flex items-center justify-between mb-3">
                      <h4 className="font-medium text-gray-700 flex items-center gap-2">
                        <CheckCircle size={16} className="text-green-600" />
                        Unidad Base
                      </h4>
                      <span className="text-xs bg-green-100 text-green-700 px-2 py-1 rounded">Por defecto</span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                      <div>
                        <label className="text-xs text-gray-600">Nombre</label>
                        <p className="font-medium">{formData.baseUnit || 'Seleccione unidad'}</p>
                      </div>
                      <div>
                        <label className="text-xs text-gray-600">Factor</label>
                        <p className="font-medium">1.00</p>
                      </div>
                      <div>
                        <label className="text-xs text-gray-600">Precio</label>
                        <p className="font-medium">Q{formData.basePrice.toFixed(2)}</p>
                      </div>
                      <div>
                        <label className="text-xs text-gray-600">Código</label>
                        <p className="font-medium">{formData.barcode || '-'}</p>
                      </div>
                    </div>
                  </div>

                  {/* Additional variations */}
                  {formData.variations.map((variation, index) => (
                    <div key={index} className="bg-white border border-gray-200 p-4 rounded-lg space-y-3">
                      {/* Nombre arriba, en su propia barra: los clientes usan nombres largos */}
                      <div className="flex items-end gap-3">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-baseline justify-between gap-2">
                            <label className="label text-xs">Nombre de la variación</label>
                            <span className={`text-xs tabular-nums ${variation.name.length >= VARIATION_NAME_MAX ? 'text-red-600 font-medium' : 'text-gray-400'}`}>
                              {variation.name.length}/{VARIATION_NAME_MAX} caracteres
                            </span>
                          </div>
                          <input
                            type="text"
                            value={variation.name}
                            maxLength={VARIATION_NAME_MAX}
                            onChange={(e) => {
                              const newVars = [...formData.variations]
                              newVars[index].name = e.target.value
                              // Compose the variation's code from the base SKU
                              // (SKU-NOMBRE) so it doesn't have to be typed by
                              // hand — only while the code is still empty, so
                              // this never overwrites one already set. Cut to
                              // the code's max so a long name can't break the save.
                              if (!newVars[index].barcode.trim() && formData.sku.trim() && e.target.value.trim()) {
                                newVars[index].barcode = `${formData.sku.trim()}-${e.target.value.trim().toUpperCase().replace(/\s+/g, '')}`.slice(0, VARIATION_CODE_MAX)
                              }
                              setFormData(prev => ({ ...prev, variations: newVars }))
                            }}
                            className="input input-sm w-full"
                            placeholder="Ej: Caja de 24 unidades"
                          />
                        </div>
                        <button
                          onClick={() => {
                            const newVars = formData.variations.filter((_, i) => i !== index)
                            setFormData(prev => ({ ...prev, variations: newVars }))
                          }}
                          className="btn-outline btn-sm text-red-600 hover:bg-red-50 shrink-0"
                          title="Quitar variación"
                          aria-label="Quitar variación"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>

                      {/* Abajo: código, conversión y precio */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="label text-xs">Código SKU</label>
                          <input
                            type="text"
                            value={variation.barcode}
                            maxLength={VARIATION_CODE_MAX}
                            onChange={(e) => {
                              const newVars = [...formData.variations]
                              newVars[index].barcode = e.target.value
                              setFormData(prev => ({ ...prev, variations: newVars }))
                            }}
                            className="input input-sm w-full"
                            placeholder="SKU-NOMBRE"
                          />
                          <p className={`text-[11px] mt-1 tabular-nums ${variation.barcode.length >= VARIATION_CODE_MAX ? 'text-red-600 font-medium' : 'text-gray-400'}`}>
                            Se compone del SKU · {variation.barcode.length}/{VARIATION_CODE_MAX} caracteres
                          </p>
                        </div>
                        <div>
                          <label className="label text-xs" title="Cuántas unidades base se descuentan del inventario al vender 1 de esta presentación">Conversión (unidades base que trae)</label>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={numDrafts[`v${index}-factor`] ?? String(variation.conversionFactor)}
                            onChange={(e) => setNumDrafts(prev => ({ ...prev, [`v${index}-factor`]: e.target.value }))}
                            onFocus={(e) => e.target.select()}
                            onBlur={() => commitNumDraft(`v${index}-factor`, n => {
                              const newVars = [...formData.variations]
                              newVars[index].conversionFactor = Math.max(0, n)
                              newVars[index].price = formData.basePrice * newVars[index].conversionFactor
                              setFormData(prev => ({ ...prev, variations: newVars }))
                            })}
                            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
                            className="input input-sm w-full"
                            placeholder="24"
                          />
                          {variation.conversionFactor > 0 && (
                            <p className="text-[11px] text-gray-400 mt-1">
                              1 = {variation.conversionFactor} {formData.baseUnit}
                            </p>
                          )}
                        </div>
                        <div>
                          <label className="label text-xs">Precio</label>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={numDrafts[`v${index}-price`] ?? (variation.price === 0 ? '' : String(variation.price))}
                            onChange={(e) => setNumDrafts(prev => ({ ...prev, [`v${index}-price`]: e.target.value }))}
                            onFocus={(e) => e.target.select()}
                            onBlur={() => commitNumDraft(`v${index}-price`, n => {
                              const newVars = [...formData.variations]
                              newVars[index].price = Math.max(0, n)
                              setFormData(prev => ({ ...prev, variations: newVars }))
                            })}
                            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
                            className="input input-sm w-full disabled:bg-gray-50 disabled:text-gray-400"
                            placeholder="0.00"
                            disabled={!canEditPrice}
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Alternate barcodes (edit mode only) */}
              {mode === 'edit' && editingProduct?.id && (
                <div className="mt-6 pt-6 border-t">
                  <h3 className="font-medium text-gray-700 flex items-center gap-2 mb-3">
                    <Barcode size={18} />
                    Códigos de Barras Alternos
                  </h3>
                  {loadingBarcodes ? (
                    <p className="text-sm text-gray-400">Cargando...</p>
                  ) : (
                    <div className="space-y-2">
                      {altBarcodes.map(b => (
                        <div key={b.id} className="flex items-center gap-2 bg-gray-50 px-3 py-2 rounded-lg">
                          <Barcode size={14} className="text-gray-400" />
                          <span className="font-mono text-sm flex-1">{b.barcode}</span>
                          {b.description && <span className="text-xs text-gray-400">{b.description}</span>}
                          <button onClick={() => handleRemoveAltBarcode(b.id)} className="text-red-400 hover:text-red-600 ml-2">
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))}
                      <div className="flex gap-2 mt-2">
                        <input
                          type="text"
                          value={newBarcode}
                          onChange={e => setNewBarcode(e.target.value)}
                          onKeyDown={e => e.key === 'Enter' && handleAddAltBarcode()}
                          placeholder="Código de barras"
                          className="input flex-1 text-sm"
                        />
                        <input
                          type="text"
                          value={newBarcodeDesc}
                          onChange={e => setNewBarcodeDesc(e.target.value)}
                          placeholder="Descripción (opcional)"
                          className="input flex-1 text-sm"
                        />
                        <button onClick={handleAddAltBarcode} className="btn-primary btn-sm flex items-center gap-1">
                          <Plus size={14} /> Agregar
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-6 py-4 border-t flex justify-end gap-3 flex-shrink-0">
              <button
                onClick={handleClose}
                className="btn-outline btn-md"
              >
                Cancelar
              </button>
              <button
                onClick={handleSave}
                className="btn-primary btn-md flex items-center gap-2"
              >
                <Save size={18} />
                Guardar Producto
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}