"use client";

import {
  startTransition,
  useEffect,
  useId,
  useOptimistic,
  useRef,
  useState,
  useTransition,
} from "react";
import Image from "next/image";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  PlusSignIcon,
  PencilEdit01Icon,
  Clock01Icon,
  Cancel01Icon,
  Tick02Icon,
  Loading03Icon,
  Search01Icon,
  FilterIcon,
  Tag01Icon,
  Upload04Icon,
  ImageDelete01Icon,
} from "@hugeicons/core-free-icons";
import { ChevronDown, ChevronUp, Edit2, Trash2, FolderOpen, EyeOff, Eye, Loader2, Plus } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { formatCurrency } from "@/lib/constants";
import { deleteServiceImageByUrl } from "@/lib/actions/service-images";
import { useUploadThing } from "@/lib/uploadthing-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DashboardHeader } from "@/components/admin/dashboard-header";
import {
  AdminEmptyState,
  AdminPageBody,
  AdminPageIntro,
  AdminSurface,
  ADMIN_CARD_HOVER_CLASS,
  ADMIN_SURFACE_CLASS,
} from "@/components/admin/admin-page";
import {
  createService,
  updateService,
  setServiceActiveState,
} from "@/lib/actions/services";
import {
  createServiceCategory,
  updateServiceCategory,
  deleteServiceCategory,
} from "@/lib/actions/service-categories";
import type { Database } from "@/lib/database.types";
import type { ServiceActionResult, ServiceWithCategory } from "@/lib/actions/services";
import Link from "next/link";
import {
  BundleEditor,
  fromBundleDrafts,
  toBundleDrafts,
  type BundleRowDraft,
} from "@/components/admin/catalog/bundle-editor";
import { EffectivePrice } from "@/components/admin/catalog/effective-price";
import { LocationField } from "@/components/admin/catalog/location-field";
import { compareAtPrice, legacyCategoryFor, totalSessions } from "@/lib/catalog/pricing";
import type { ServiceInput, ServiceLocation } from "@/lib/catalog/types";
import { CATALOG_ERRORS, CATALOG_LIMITS, validateServiceInput } from "@/lib/catalog/validation";
import { cn } from "@/lib/utils";
import {
  getAllowedServiceImageTypes,
  getMaxServiceImageSizeBytes,
  hasServiceImage,
  resolveServiceImageUrl,
} from "@/lib/utils/serviceImages";

type ServiceCategoryRow = Database["public"]["Tables"]["service_categories"]["Row"];
type UploadStatus = "idle" | "uploading" | "error";

interface ServiceFormData {
  name: string;
  description: string;
  duration: string;
  base_price: string;
  list_price: string;
  category_id: string;
  location_id: string;
  isBundle: boolean;
  bundleRows: BundleRowDraft[];
}

const DEFAULT_FORM: ServiceFormData = {
  name: "",
  description: "",
  duration: "60",
  base_price: "500000",
  list_price: "",
  category_id: "",
  location_id: "",
  isBundle: false,
  bundleRows: [],
};

const MAX_IMAGE_SIZE_MB = Math.floor(getMaxServiceImageSizeBytes() / (1024 * 1024));

interface ServicesClientProps {
  initialServices: ServiceWithCategory[];
  initialCategories: ServiceCategoryRow[];
  initialLocations?: ServiceLocation[];
}

type ServiceRow = ServiceWithCategory & { isSyncing?: boolean };

/** Insert or replace a service row and mark it as syncing with the server. */
function upsertOptimisticService(
  rows: ServiceRow[],
  service: ServiceWithCategory,
): ServiceRow[] {
  const syncing: ServiceRow = { ...service, isSyncing: true };
  return rows.some((row) => row.id === service.id)
    ? rows.map((row) => (row.id === service.id ? syncing : row))
    : [...rows, syncing];
}

export function ServicesClient({ initialServices, initialCategories, initialLocations = [] }: ServicesClientProps) {
  const { user } = useAuth();
  const { showToast } = useToast();
  
  const searchInputId = useId();
  const categoryFilterId = useId();
  const serviceNameId = useId();
  const serviceDescriptionId = useId();
  const serviceDurationId = useId();
  const servicePriceId = useId();
  const serviceListPriceId = useId();
  const serviceCategoryId = useId();
  const serviceImageId = useId();
  const uploadErrorId = useId();

  // Services render from server props. Every service action revalidates
  // /admin/services, so optimistic rows are replaced by fresh server data in
  // the same transition, or dropped if the action fails.
  const [services, applyOptimisticService] = useOptimistic<
    ServiceRow[],
    ServiceWithCategory
  >(initialServices, upsertOptimisticService);
  const [categories, setCategories] = useState<ServiceCategoryRow[]>(initialCategories);
  const [locations, setLocations] = useState<ServiceLocation[]>(initialLocations);
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");

  // Service form state
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<ServiceFormData>(DEFAULT_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, startSaveTransition] = useTransition();
  
  // Category form state
  const [isCategoriesOpen, setIsCategoriesOpen] = useState(false);
  const [isCatDialogOpen, setIsCatDialogOpen] = useState(false);
  const [categoryToDelete, setCategoryToDelete] = useState<string | null>(null);
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [catName, setCatName] = useState("");
  const [isCatBusy, setIsCatBusy] = useState(false);
  const categoryDeleteInFlightRef = useRef(false);

  // Upload state
  const [selectedImageFile, setSelectedImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState("");
  const [originalImageUrl, setOriginalImageUrl] = useState("");
  const [removeCurrentImage, setRemoveCurrentImage] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<UploadStatus>("idle");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const isSuperAdmin = user?.role === "SUPER_ADMIN";
  const canCreateService = isSuperAdmin;
  const canManageServiceImages = isSuperAdmin;
  const { startUpload, isUploading: isUploadThingUploading } = useUploadThing(
    "serviceImageUploader",
    {
      uploadProgressGranularity: "fine",
      onUploadProgress: () => {
        setUploadStatus("uploading");
      },
    }
  );

  const resetImageState = (imageUrl = "") => {
    setSelectedImageFile(null);
    setImagePreviewUrl(imageUrl);
    setOriginalImageUrl(imageUrl);
    setRemoveCurrentImage(false);
    setUploadStatus("idle");
    setUploadError(null);
    setFileInputKey((prev) => prev + 1);
  };

  useEffect(() => {
    if (!imagePreviewUrl.startsWith("blob:")) {
      return;
    }
    return () => {
      URL.revokeObjectURL(imagePreviewUrl);
    };
  }, [imagePreviewUrl]);

  const filteredServices = services.filter((service) => {
    const matchesSearch =
      service.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      service.description?.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCategory = categoryFilter === "ALL" || service.category_id === categoryFilter;
    return matchesSearch && matchesCategory;
  });

  const handleOpenCreate = () => {
    if (!canCreateService) {
      showToast("Hanya super admin yang dapat menambahkan layanan baru.", "error");
      return;
    }

    setFormData(DEFAULT_FORM);
    setFormError(null);
    resetImageState();
    setIsEditing(false);
    setEditingId(null);
    setIsDialogOpen(true);
  };

  const handleOpenEdit = (service: ServiceWithCategory) => {
    setFormData({
      name: service.name,
      description: service.description || "",
      duration: String(service.duration),
      base_price: String(service.base_price),
      list_price: service.list_price ? String(service.list_price) : "",
      category_id: service.category_id || "",
      location_id: service.location_id || "",
      isBundle: service.kind === "bundle",
      bundleRows: toBundleDrafts(service.components),
    });
    setFormError(null);
    resetImageState(service.image_url || "");
    setIsEditing(true);
    setEditingId(service.id);
    setIsDialogOpen(true);
  };

  const handleSelectImage = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (!canManageServiceImages) {
      setUploadStatus("error");
      setUploadError("Gambar layanan hanya dapat diubah oleh super admin.");
      showToast("Gambar layanan hanya dapat diubah oleh super admin.", "error");
      return;
    }

    const file = event.target.files?.[0];
    if (!file) return;

    const allowedTypes = getAllowedServiceImageTypes();
    if (!allowedTypes.includes(file.type as (typeof allowedTypes)[number])) {
      setUploadStatus("error");
      setUploadError("Silakan pilih gambar JPG, PNG, atau WebP.");
      showToast("Silakan pilih gambar JPG, PNG, atau WebP.", "error");
      return;
    }

    if (file.size > getMaxServiceImageSizeBytes()) {
      setUploadStatus("error");
      setUploadError(`Ukuran gambar maksimal ${MAX_IMAGE_SIZE_MB}MB.`);
      showToast(`Ukuran gambar maksimal ${MAX_IMAGE_SIZE_MB}MB.`, "error");
      return;
    }

    setSelectedImageFile(file);
    setImagePreviewUrl(URL.createObjectURL(file));
    setRemoveCurrentImage(false);
    setUploadStatus("idle");
    setUploadError(null);
  };

  const handleRemoveImage = () => {
    if (!canManageServiceImages) {
      setUploadStatus("error");
      setUploadError("Gambar layanan hanya dapat diubah oleh super admin.");
      showToast("Gambar layanan hanya dapat diubah oleh super admin.", "error");
      return;
    }

    setSelectedImageFile(null);
    setImagePreviewUrl("");
    setRemoveCurrentImage(true);
    setUploadStatus("idle");
    setUploadError(null);
    setFileInputKey((prev) => prev + 1);
  };

  const uploadImageIfNeeded = async () => {
    if (!selectedImageFile) {
      return { uploadedImageUrl: null as string | null };
    }
    if (!canManageServiceImages) {
      throw new Error("Gambar layanan hanya dapat diubah oleh super admin.");
    }

    setUploadStatus("uploading");
    setUploadError(null);
    const uploadedFiles = await startUpload([selectedImageFile]);
    const uploadedImage = uploadedFiles?.[0];

    if (!uploadedImage) {
      throw new Error("Gagal mengunggah gambar layanan.");
    }

    setUploadStatus("idle");
    return { uploadedImageUrl: uploadedImage.ufsUrl };
  };

  const cleanupImage = async (imageUrl: string | null) => {
    if (!imageUrl) return;
    const result = await deleteServiceImageByUrl(imageUrl);
    if (!result.success) {
      throw new Error(result.error || "Gagal menghapus gambar layanan.");
    }
  };

  const toInput = (imageUrl?: string | null): ServiceInput => ({
    name: formData.name,
    description: formData.description || null,
    duration: Number(formData.duration),
    base_price: Number(formData.base_price),
    list_price: formData.list_price.trim() ? Number(formData.list_price) : null,
    category_id: formData.category_id,
    location_id: formData.location_id || null,
    components: formData.isBundle ? fromBundleDrafts(formData.bundleRows) : [],
    ...(imageUrl !== undefined ? { image_url: imageUrl } : {}),
  });

  const showFormError = (message: string) => {
    setFormError(message);
    showToast(message, "error");
  };

  /** The row as it will look once saved. */
  const optimisticFields = (input: ServiceInput, previous?: ServiceWithCategory) => {
    const components = input.components ?? [];
    const kind = components.length > 0 ? "bundle" : "single";
    const category =
      categories.find((c) => c.id === input.category_id) ?? previous?.category_relation ?? null;
    const promotion = previous?.promotion && previous.price < input.base_price ? previous.promotion : null;
    const price = promotion && previous ? previous.price : input.base_price;
    return {
      name: input.name.trim(),
      description: input.description,
      duration: input.duration,
      base_price: input.base_price,
      list_price: input.list_price,
      price,
      kind,
      category: legacyCategoryFor(kind, category?.slug),
      category_id: input.category_id,
      category_relation: category,
      location_id: input.location_id,
      location_name: locations.find((l) => l.id === input.location_id)?.name ?? null,
      promotion,
      active_promotion_id: promotion?.id ?? null,
      compare_at_price: compareAtPrice(price, input.base_price, input.list_price),
      session_count: totalSessions(components) || 1,
      components: components.map((c) => {
        const treatment = services.find((s) => s.id === c.component_id);
        return {
          ...c,
          name: treatment?.name ?? c.label ?? "",
          resolved_duration: c.duration ?? treatment?.duration ?? null,
        };
      }),
      updated_at: new Date().toISOString(),
    };
  };

  const saveService = async () => {
    let uploadedImageUrl: string | null = null;
    let nextImageUrl: string | null = removeCurrentImage ? null : originalImageUrl || null;
    setFormError(null);

    try {
      if (selectedImageFile) {
        const uploaded = await uploadImageIfNeeded();
        uploadedImageUrl = uploaded.uploadedImageUrl;
        nextImageUrl = uploaded.uploadedImageUrl;
      }

      if (!hasServiceImage(nextImageUrl)) {
        const message = "Gambar layanan wajib diunggah sebelum layanan disimpan.";
        setUploadStatus("error");
        setUploadError(message);
        showToast(message, "error");
        return;
      }

      let result: ServiceActionResult;
      try {
        if (isEditing && editingId) {
          const previousService = services.find((s) => s.id === editingId);
          const imageChanged = nextImageUrl !== (originalImageUrl || null);
          const input = toInput(imageChanged ? nextImageUrl : undefined);
          if (previousService) {
            applyOptimisticService({
              ...previousService,
              ...optimisticFields(input, previousService),
              image_url: nextImageUrl,
            });
          }
          result = await updateService(editingId, input);
        } else {
          const input = toInput(nextImageUrl);
          applyOptimisticService({
            id: `temp-${Date.now()}`,
            ...optimisticFields(input),
            image_url: nextImageUrl,
            is_active: true,
            scalev_product_id: null,
            scalev_variant_id: null,
            scalev_variant_unique_id: null,
            scalev_sync_status: null,
            scalev_last_synced_at: null,
            created_at: new Date().toISOString(),
          });
          result = await createService(input);
        }
      } catch (error) {
        console.error(error);
        result = { ok: false, error: "Gagal menyimpan layanan. Coba lagi." };
      }

      if (!result.ok) {
        if (uploadedImageUrl) {
          await cleanupImage(uploadedImageUrl).catch(console.error);
        }
        showFormError(result.error);
        return;
      }

      setIsDialogOpen(false);
      resetImageState(result.data.image_url || "");
      if (!isEditing) {
        setFormData(DEFAULT_FORM);
        showToast("Layanan berhasil dibuat.", "success");
        return;
      }

      showToast("Layanan berhasil diperbarui.", "success");
      if (originalImageUrl && originalImageUrl !== nextImageUrl) {
        try {
          await cleanupImage(originalImageUrl);
        } catch (error) {
          console.error(error);
          showToast("Layanan diperbarui, tetapi gambar lama gagal dihapus.", "error");
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Gagal menyimpan layanan.";
      setUploadStatus(selectedImageFile ? "error" : "idle");
      setUploadError(selectedImageFile ? message : null);
      showToast(message, "error");
    }
  };

  const handleSave = () => {
    if (!formData.name.trim() || !Number(formData.base_price)) {
      showFormError("Mohon lengkapi field wajib.");
      return;
    }

    if (!isEditing && !canCreateService) {
      showToast("Hanya super admin yang dapat menambahkan layanan baru.", "error");
      return;
    }

    if (uploadStatus === "uploading" || isSaving) {
      return;
    }

    if (formData.isBundle && formData.bundleRows.length === 0) {
      showFormError(CATALOG_ERRORS.bundleSize);
      return;
    }
    const parsed = validateServiceInput(toInput());
    if (!parsed.ok) {
      showFormError(parsed.error);
      return;
    }

    startSaveTransition(saveService);
  };

  const handleToggleService = (service: ServiceWithCategory) => {
    const nextIsActive = !service.is_active;

    // Each toggle is its own action, so several cards can sync at once; the
    // row's isSyncing flag drives its disabled/spinner state.
    startTransition(async () => {
      applyOptimisticService({
        ...service,
        is_active: nextIsActive,
        updated_at: new Date().toISOString(),
      });

      try {
        const result = await setServiceActiveState(service.id, nextIsActive);
        if (!result.ok) {
          showToast(result.error, "error");
          return;
        }

        showToast(
          nextIsActive ? "Layanan berhasil diaktifkan." : "Layanan berhasil dinonaktifkan.",
          "success"
        );
      } catch {
        showToast("Gagal mengubah status layanan.", "error");
      }
    });
  };

  const handleSaveCategory = async () => {
    if (!catName.trim()) return;
    setIsCatBusy(true);
    try {
      if (editingCatId) {
        const updated = await updateServiceCategory(editingCatId, { name: catName });
        setCategories((prev) => prev.map((c) => (c.id === editingCatId ? updated : c)));
        showToast("Kategori berhasil diperbarui", "success");
      } else {
        const created = await createServiceCategory({ name: catName, isActive: true });
        setCategories((prev) => [...prev, created]);
        showToast("Kategori berhasil ditambahkan", "success");
      }
      setIsCatDialogOpen(false);
    } catch (error: unknown) {
      showToast(error instanceof Error ? error.message : "Gagal menyimpan kategori", "error");
    } finally {
      setIsCatBusy(false);
    }
  };

  const handleToggleCategory = async (category: ServiceCategoryRow) => {
    try {
      const updated = await updateServiceCategory(category.id, { 
        name: category.name, 
        isActive: !category.is_active 
      });
      setCategories((prev) => prev.map((c) => (c.id === category.id ? updated : c)));
      showToast(`Kategori ${updated.is_active ? 'diaktifkan' : 'dinonaktifkan'}`, "success");
    } catch (error: unknown) {
      showToast(error instanceof Error ? error.message : "Gagal mengubah status kategori", "error");
    }
  };

  const handleDeleteCategory = async () => {
    if (!categoryToDelete || categoryDeleteInFlightRef.current) return;
    const id = categoryToDelete;
    categoryDeleteInFlightRef.current = true;
    setIsCatBusy(true);

    try {
      await deleteServiceCategory(id);
      setCategories((prev) => prev.filter((c) => c.id !== id));
      if (categoryFilter === id) setCategoryFilter("ALL");
      setCategoryToDelete(null);
      showToast("Kategori berhasil dihapus", "success");
    } catch (error: unknown) {
      showToast(error instanceof Error ? error.message : "Gagal menghapus kategori", "error");
    } finally {
      categoryDeleteInFlightRef.current = false;
      setIsCatBusy(false);
    }
  };

  const editingService = editingId ? initialServices.find((s) => s.id === editingId) : undefined;
  const treatments = initialServices.filter((s) => s.kind !== "bundle" && s.id !== editingId);
  const usedIn = editingId
    ? initialServices
        .filter((s) => s.components.some((c) => c.component_id === editingId))
        .map((s) => s.name)
    : [];

  const isBusy = isSaving || uploadStatus === "uploading" || isUploadThingUploading;
  const previewImageUrl = selectedImageFile
    ? imagePreviewUrl
    : removeCurrentImage
      ? ""
      : originalImageUrl;

  return (
    <main aria-labelledby="services-page-title" className="contents">
      <DashboardHeader title="Manajemen Layanan" showActions={false} />
      <AdminPageBody>
        <AdminPageIntro
          title="Kelola layanan spa"
          titleId="services-page-title"
          description={
            <>
              Kelola layanan spa, harga, dan ketersediaannya
              {!canCreateService ? (
                <span className="mt-1 block">
                  Penambahan layanan baru dan perubahan gambar hanya tersedia untuk super admin.
                </span>
              ) : null}
            </>
          }
        >
          <Button asChild variant="outline" className="min-h-11 w-full sm:w-auto">
            <Link href="/admin/promotions">Kelola Promosi</Link>
          </Button>
          {canCreateService ? (
            <Button
              onClick={handleOpenCreate}
              className="min-h-11 w-full sm:w-auto"
            >
              <HugeiconsIcon icon={PlusSignIcon} size={16} className="mr-2" />
              Tambah Layanan
            </Button>
          ) : null}
        </AdminPageIntro>

        {/* Category Management Block */}
        <Collapsible
          open={isCategoriesOpen}
          onOpenChange={setIsCategoriesOpen}
          className={cn(ADMIN_SURFACE_CLASS, "overflow-hidden")}
        >
          <div className="flex items-center justify-between p-4 sm:p-5">
            <div className="flex items-center gap-3">
              <div className="rounded-xl bg-primary/10 p-2 text-primary">
                <FolderOpen className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-semibold text-foreground">Kelola Kategori</h3>
                <p className="text-sm text-muted-foreground">Tambah, ubah, atau nonaktifkan kategori layanan.</p>
              </div>
            </div>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" size="sm" className="w-9 p-0">
                {isCategoriesOpen ? (
                  <ChevronUp className="h-5 w-5 text-muted-foreground" />
                ) : (
                  <ChevronDown className="h-5 w-5 text-muted-foreground" />
                )}
                <span className="sr-only">Buka atau tutup kategori</span>
              </Button>
            </CollapsibleTrigger>
          </div>
          <CollapsibleContent>
            <div className="border-t border-border p-4 sm:p-5">
              <div className="mb-4 flex justify-end">
                <Button
                  size="sm"
                  onClick={() => {
                    setEditingCatId(null);
                    setCatName("");
                    setIsCatDialogOpen(true);
                  }}
                  className="h-9"
                >
                  <Plus className="mr-2 h-4 w-4" />
                  Tambah Kategori
                </Button>
              </div>
              <div className="rounded-xl border border-border overflow-hidden">
                <Table>
                  <TableHeader className="bg-muted/50">
                    <TableRow>
                      <TableHead>Nama Kategori</TableHead>
                      <TableHead className="w-[100px]">Status</TableHead>
                      <TableHead className="w-[150px] text-right">Aksi</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {categories.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={3} className="text-center text-muted-foreground py-6">
                          Belum ada kategori kustom.
                        </TableCell>
                      </TableRow>
                    ) : (
                      categories.map((cat) => (
                        <TableRow key={cat.id}>
                          <TableCell className="font-medium text-foreground">{cat.name}</TableCell>
                          <TableCell>
                            <span
                              className={cn(
                                "rounded-full px-2 py-1 text-xs",
                                cat.is_active
                                  ? "bg-primary/10 text-primary"
                                  : "bg-destructive/10 text-destructive"
                              )}
                            >
                              {cat.is_active ? "Aktif" : "Nonaktif"}
                            </span>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-2">
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 w-8 p-0"
                                onClick={() => handleToggleCategory(cat)}
                                title={cat.is_active ? "Nonaktifkan" : "Aktifkan"}
                              >
                                {cat.is_active ? (
                                  <EyeOff className="h-4 w-4 text-muted-foreground hover:text-foreground" />
                                ) : (
                                  <Eye className="h-4 w-4 text-muted-foreground hover:text-foreground" />
                                )}
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 w-8 p-0"
                                onClick={() => {
                                  setEditingCatId(cat.id);
                                  setCatName(cat.name);
                                  setIsCatDialogOpen(true);
                                }}
                                title="Ubah Kategori"
                              >
                                <Edit2 className="h-4 w-4 text-muted-foreground hover:text-foreground" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 w-8 p-0 hover:bg-destructive/10 hover:text-destructive"
                                onClick={() => setCategoryToDelete(cat.id)}
                                title="Hapus Kategori"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </div>
          </CollapsibleContent>
        </Collapsible>

        <AdminSurface>
          <form
            aria-label="Filter layanan"
            className="flex flex-col gap-4 lg:flex-row lg:items-end"
            onSubmit={(event) => event.preventDefault()}
          >
            <div className="flex-1 space-y-2">
              <label htmlFor={searchInputId} className="text-sm font-medium text-foreground">
                Cari layanan
              </label>
              <div className="relative flex-1">
              <HugeiconsIcon
                icon={Search01Icon}
                size={18}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                id={searchInputId}
                placeholder="Cari layanan..."
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                aria-describedby="services-results-status"
                className="h-11 pl-10"
              />
            </div>
            </div>

            <div className="space-y-2 lg:w-[240px]">
              <label htmlFor={categoryFilterId} className="text-sm font-medium text-foreground">
                Kategori
              </label>
              <Select
                value={categoryFilter}
                onValueChange={(value) => setCategoryFilter(value)}
              >
                <SelectTrigger id={categoryFilterId} aria-label="Filter berdasarkan kategori" className="min-h-11 w-full">
                <HugeiconsIcon icon={FilterIcon} size={16} className="mr-2" />
                <SelectValue placeholder="Semua kategori" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Semua Kategori</SelectItem>
                  {categories.map((cat) => (
                    <SelectItem key={cat.id} value={cat.id}>
                      {cat.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <p
              id="services-results-status"
              className="text-sm text-muted-foreground lg:min-w-[180px] lg:text-right"
              aria-live="polite"
            >
              {filteredServices.length} layanan ditampilkan
            </p>
          </form>
        </AdminSurface>

        {filteredServices.length === 0 ? (
          <AdminSurface padded={false}>
            <AdminEmptyState
              icon={<HugeiconsIcon icon={Tag01Icon} size={22} />}
              title="Tidak ada layanan ditemukan"
              description={
                searchQuery || categoryFilter !== "ALL"
                  ? "Coba sesuaikan kata kunci atau filter Anda"
                  : "Buat layanan pertama Anda untuk memulai"
              }
            >
              {!searchQuery && categoryFilter === "ALL" && canCreateService ? (
                <Button onClick={handleOpenCreate} className="min-h-11">
                  <HugeiconsIcon icon={PlusSignIcon} size={18} className="mr-2" />
                  Buat Layanan
                </Button>
              ) : null}
            </AdminEmptyState>
          </AdminSurface>
        ) : (
          <section aria-label="Daftar layanan" aria-busy={isBusy}>
            <div className="grid grid-cols-1 gap-4 sm:gap-5 md:grid-cols-2 xl:grid-cols-3">
            {filteredServices.map((service) => {
              const isOptimistic = Boolean(service.isSyncing);
              const badgeLabel = service.category_relation?.name || "Layanan";
              
              return (
                <article
                  key={service.id}
                  className={cn(
                    ADMIN_CARD_HOVER_CLASS,
                    "overflow-hidden rounded-xl border border-border bg-card focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2",
                    !service.is_active && "opacity-60",
                    isOptimistic && "opacity-70 saturate-50",
                  )}
                  aria-labelledby={`service-name-${service.id}`}
                >
                    <div className="relative h-44 sm:h-40">
                      <Image
                      src={resolveServiceImageUrl(service.image_url)}
                        alt={service.name}
                        fill
                        sizes="(max-width: 768px) 100vw, (max-width: 1024px) 50vw, 33vw"
                        className="object-cover"
                      />
                    <div className="absolute right-3 top-3 flex flex-wrap justify-end gap-2">
                      {isOptimistic && (
                        <span
                          className="flex items-center gap-1 rounded-full bg-muted px-2 py-1 text-xs text-muted-foreground"
                          aria-live="polite"
                        >
                          <HugeiconsIcon icon={Loading03Icon} size={12} className="animate-spin" />
                          Menyinkronkan
                        </span>
                      )}
                      <span
                        className={cn(
                          "rounded-full px-2 py-1 text-xs",
                          service.is_active
                            ? "bg-primary text-primary-foreground"
                            : "bg-destructive text-destructive-foreground"
                        )}
                      >
                        {service.is_active ? "Aktif" : "Nonaktif"}
                      </span>
                    </div>
                    <div className="absolute bottom-3 left-3">
                      <span className="rounded-full bg-card/95 px-2 py-1 text-xs font-medium text-foreground backdrop-blur">
                        {badgeLabel}
                      </span>
                    </div>
                  </div>

                  <div className="p-4 sm:p-5">
                    <h3 id={`service-name-${service.id}`} className="mb-1 font-sans text-lg font-semibold text-foreground sm:text-xl">
                      {service.name}
                    </h3>
                    {service.location_name && service.location_name !== badgeLabel ? (
                      <p className="mb-1 text-sm text-muted-foreground">{service.location_name}</p>
                    ) : null}
                    {service.components.length > 0 ? (
                      <div className="mb-3 rounded-lg bg-muted/50 px-3 py-2 text-sm">
                        <p className="font-medium text-foreground">Bundle · {service.session_count} sesi</p>
                        <p className="line-clamp-2 text-muted-foreground">
                          {service.components.map((c) => `${c.quantity}x ${c.name}`).join(", ")}
                        </p>
                      </div>
                    ) : null}
                    {service.description || service.components.length === 0 ? (
                      <p className="mb-4 min-h-[40px] line-clamp-3 text-sm leading-6 text-muted-foreground">
                        {service.description || "Tidak ada deskripsi"}
                      </p>
                    ) : null}
                    {service.promotion ? (
                      <p className="mb-2 w-fit max-w-full rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary break-words">
                        {service.promotion.name}
                      </p>
                    ) : null}

                    <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-center gap-1 text-muted-foreground">
                        <HugeiconsIcon icon={Clock01Icon} size={16} />
                        <span className="text-sm">{service.duration} menit</span>
                      </div>
                      <span className="flex flex-wrap items-baseline gap-2 tabular-nums">
                        {service.compare_at_price ? (
                          <s className="text-sm text-muted-foreground">
                            <span className="sr-only">Harga coret </span>
                            {formatCurrency(service.compare_at_price)}
                          </s>
                        ) : null}
                        <span className="font-semibold text-foreground">
                          {formatCurrency(service.price)}
                        </span>
                      </span>
                    </div>

                    <div className="flex flex-col gap-2 border-t border-border pt-4 sm:flex-row">
                      <Button
                        onClick={() => handleOpenEdit(service)}
                        disabled={isOptimistic}
                        className="min-h-11 flex-1 bg-primary text-primary-foreground hover:bg-primary/90"
                        aria-label={`Ubah ${service.name}`}
                      >
                        <HugeiconsIcon icon={PencilEdit01Icon} size={14} className="mr-1" />
                        Ubah
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => handleToggleService(service)}
                        disabled={isOptimistic}
                        className={cn(
                          "min-h-11 flex-1",
                          service.is_active
                            ? "border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"
                            : "border-primary/30 text-primary hover:bg-primary/10 hover:text-primary"
                        )}
                        aria-label={`${service.is_active ? "Nonaktifkan" : "Aktifkan"} ${service.name}`}
                      >
                        {isOptimistic ? (
                          <HugeiconsIcon icon={Loading03Icon} size={14} className="animate-spin" />
                        ) : service.is_active ? (
                          <>
                            <EyeOff className="mr-2 h-4 w-4" />
                            Nonaktifkan
                          </>
                        ) : (
                          <>
                            <Eye className="mr-2 h-4 w-4" />
                            Aktifkan
                          </>
                        )}
                      </Button>
                    </div>
                  </div>
                </article>
              );
            })}
            </div>
          </section>
        )}
      </AdminPageBody>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="max-h-[90vh] w-[calc(100vw-1.5rem)] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="font-sans text-xl font-semibold">
              {isEditing ? "Ubah Layanan" : "Tambah Layanan Baru"}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-5 py-4">
            <div>
              <label htmlFor={serviceNameId} className="mb-1.5 block text-sm font-medium text-foreground">
                Nama Layanan *
              </label>
              <Input
                id={serviceNameId}
                value={formData.name}
                maxLength={CATALOG_LIMITS.serviceName}
                onChange={(event) =>
                  setFormData((prev) => ({ ...prev, name: event.target.value }))
                }
                placeholder="Misal: Balinese Massage"
                className="min-h-11"
                aria-required="true"
              />
            </div>

            <div>
              <label
                htmlFor={serviceDescriptionId}
                className="mb-1.5 block text-sm font-medium text-foreground"
              >
                Deskripsi
              </label>
              <textarea
                id={serviceDescriptionId}
                value={formData.description}
                onChange={(event) =>
                  setFormData((prev) => ({ ...prev, description: event.target.value }))
                }
                placeholder="Tulis deskripsi layanan..."
                rows={3}
                className="w-full resize-none rounded-lg border border-border px-3 py-2 text-sm leading-6 focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor={servicePriceId} className="mb-1.5 block text-sm font-medium text-foreground">
                  Harga jual normal (IDR) *
                </label>
                <Input
                  id={servicePriceId}
                  type="number"
                  min={1}
                  step={1000}
                  value={formData.base_price}
                  onChange={(event) =>
                    setFormData((prev) => ({ ...prev, base_price: event.target.value }))
                  }
                  className="min-h-11"
                  aria-required="true"
                />
              </div>
              <div>
                <label htmlFor={serviceListPriceId} className="mb-1.5 block text-sm font-medium text-foreground">
                  Harga coret (IDR)
                </label>
                <Input
                  id={serviceListPriceId}
                  type="number"
                  min={1}
                  step={1000}
                  value={formData.list_price}
                  placeholder="Opsional"
                  onChange={(event) =>
                    setFormData((prev) => ({ ...prev, list_price: event.target.value }))
                  }
                  className="min-h-11"
                  aria-describedby={`${serviceListPriceId}-hint`}
                />
              </div>
              <p id={`${serviceListPriceId}-hint`} className="-mt-2 text-xs text-muted-foreground sm:col-span-2">
                Harga coret tampil dicoret di samping harga jual. Isi jika lebih tinggi dari harga jual normal.
              </p>
            </div>

            {editingService ? (
              <EffectivePrice service={editingService} draftBasePrice={Number(formData.base_price)} />
            ) : null}

            <div>
              <label htmlFor={serviceDurationId} className="mb-1.5 block text-sm font-medium text-foreground">
                Durasi (menit) *
              </label>
              <Input
                id={serviceDurationId}
                type="number"
                min={1}
                max={CATALOG_LIMITS.duration}
                step={15}
                value={formData.duration}
                onChange={(event) =>
                  setFormData((prev) => ({ ...prev, duration: event.target.value }))
                }
                className="min-h-11"
                aria-required="true"
              />
            </div>

            <div>
              <label htmlFor={serviceCategoryId} className="mb-1.5 block text-sm font-medium text-foreground">
                Kategori *
              </label>
              <Select
                value={formData.category_id}
                onValueChange={(value) =>
                  setFormData((prev) => ({ ...prev, category_id: value }))
                }
              >
                <SelectTrigger id={serviceCategoryId} className="min-h-11" aria-required="true">
                  <SelectValue placeholder="Pilih Kategori" />
                </SelectTrigger>
                <SelectContent>
                  {categories
                    .filter((c) => c.is_active || c.id === formData.category_id)
                    .map((cat) => (
                    <SelectItem key={cat.id} value={cat.id}>
                      {cat.name} {!cat.is_active && "(Nonaktif)"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <LocationField
              value={formData.location_id}
              locations={locations}
              disabled={isBusy}
              onChange={(location_id) => setFormData((prev) => ({ ...prev, location_id }))}
              onCreated={(location) => setLocations((prev) => [...prev, location])}
            />

            <BundleEditor
              isBundle={formData.isBundle}
              rows={formData.bundleRows}
              treatments={treatments}
              usedIn={usedIn}
              disabled={isBusy}
              onChange={({ isBundle, rows }) =>
                setFormData((prev) => ({ ...prev, isBundle, bundleRows: rows }))
              }
            />

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label htmlFor={serviceImageId} className="block text-sm font-medium text-foreground">
                  Gambar Layanan
                </label>
                {canManageServiceImages ? (
                  <span className="text-xs text-muted-foreground">
                    JPG, PNG, WebP hingga {MAX_IMAGE_SIZE_MB}MB
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">
                    Hanya super admin yang dapat mengubah gambar
                  </span>
                )}
              </div>

              {canManageServiceImages && (
                <Input
                  id={serviceImageId}
                  key={fileInputKey}
                  type="file"
                  accept={getAllowedServiceImageTypes().join(",")}
                  onChange={handleSelectImage}
                  disabled={isBusy}
                  className="min-h-11"
                  aria-describedby={uploadError ? uploadErrorId : undefined}
                />
              )}

              <div className="overflow-hidden rounded-xl border border-dashed border-border bg-muted/20">
                {selectedImageFile || originalImageUrl ? (
                  <div className="relative h-40">
                    <Image
                      src={resolveServiceImageUrl(previewImageUrl)}
                      alt="Pratinjau layanan"
                      fill
                      sizes="(max-width: 768px) 100vw, 512px"
                      className="object-cover"
                    />
                  </div>
                ) : (
                  <div className="relative h-40">
                    <Image
                      src={resolveServiceImageUrl("")}
                      alt="Placeholder layanan"
                      fill
                      sizes="(max-width: 768px) 100vw, 512px"
                      className="object-cover opacity-80"
                    />
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-background/45 text-sm text-foreground backdrop-blur-[1px]">
                      <HugeiconsIcon icon={Upload04Icon} size={24} />
                      <span>Unggah gambar layanan</span>
                    </div>
                  </div>
                )}
              </div>

              {canManageServiceImages ? (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleRemoveImage}
                    disabled={isBusy || (!imagePreviewUrl && !originalImageUrl)}
                    className="min-h-11 w-full sm:w-auto"
                  >
                    <HugeiconsIcon icon={ImageDelete01Icon} size={16} className="mr-2" />
                    Hapus Gambar
                  </Button>
                  {uploadStatus === "uploading" && (
                    <span className="flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
                      <HugeiconsIcon icon={Loading03Icon} size={14} className="animate-spin" />
                      Mengunggah gambar...
                    </span>
                  )}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Gambar layanan tetap terlihat, tetapi perubahan gambar hanya dapat dilakukan oleh super admin.
                </p>
              )}

              {removeCurrentImage && !selectedImageFile && (
                <p className="text-sm text-muted-foreground">
                  Gambar saat ini akan dihapus ketika Anda menyimpan layanan ini.
                </p>
              )}

              {uploadError && (
                <p id={uploadErrorId} className="text-sm text-destructive" role="alert">
                  {uploadError}
                </p>
              )}
            </div>
          </div>

          {formError ? (
            <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {formError}
            </p>
          ) : null}

          <div className="flex flex-col-reverse gap-3 border-t border-border pt-4 sm:flex-row sm:justify-end">
            <Button
              variant="outline"
              onClick={() => setIsDialogOpen(false)}
              disabled={isBusy}
              className="min-h-11 w-full sm:w-auto"
            >
              <HugeiconsIcon icon={Cancel01Icon} size={16} className="mr-1" />
              Batal
            </Button>
            <Button
              onClick={handleSave}
              disabled={isBusy}
              className="min-h-11 w-full bg-primary hover:bg-primary/90 sm:w-auto"
            >
              {isBusy ? (
                <HugeiconsIcon icon={Loading03Icon} size={16} className="mr-1 animate-spin" />
              ) : (
                <HugeiconsIcon icon={Tick02Icon} size={16} className="mr-1" />
              )}
              {isEditing ? "Simpan Perubahan" : "Buat Layanan"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Category Dialog */}
      <Dialog open={isCatDialogOpen} onOpenChange={setIsCatDialogOpen}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle className="font-sans text-xl font-semibold">
              {editingCatId ? "Ubah Kategori" : "Tambah Kategori"}
            </DialogTitle>
          </DialogHeader>
          <div className="py-4">
            <label htmlFor="category-name" className="mb-1.5 block text-sm font-medium">Nama Kategori *</label>
            <Input
              id="category-name"
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="Misal: Lulur Tradisional"
              autoFocus
              className="min-h-11"
            />
          </div>
          <div className="flex justify-end gap-3 border-t border-border pt-4">
            <Button variant="outline" onClick={() => setIsCatDialogOpen(false)} disabled={isCatBusy} className="min-h-11">
              Batal
            </Button>
            <Button onClick={handleSaveCategory} disabled={isCatBusy || !catName.trim()} className="min-h-11 bg-primary text-primary-foreground hover:bg-primary/90">
              {isCatBusy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Simpan
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(categoryToDelete)}
        onOpenChange={(open) => !open && !isCatBusy && setCategoryToDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus kategori?</AlertDialogTitle>
            <AlertDialogDescription>
              Kategori yang masih dipakai layanan tidak bisa dihapus.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isCatBusy}>Batal</AlertDialogCancel>
            <Button
              variant="destructive"
              onClick={() => void handleDeleteCategory()}
              disabled={isCatBusy}
            >
              Hapus kategori
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}
