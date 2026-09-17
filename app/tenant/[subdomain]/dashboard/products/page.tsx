"use client";
import { useEffect, useState } from "react";
import { createClient } from '@/lib/supabase/client';
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import ProductFormModal, { ProductFormData } from "@/components/products/ProductModal";
import ConfirmationModal from "@/components/ui/confirmation";
import { Button } from "@/components/ui/button";
import { Plus, Search } from "lucide-react";

export default function Products() {
  const supabase = createClient();

  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState<boolean>(true);

  const [products, setProducts] = useState<ProductFormData[]>([]);

  const [storeId, setStoreId] = useState();

  // ==========================================
  // 1. دالة جلب البيانات من Supabase
  // ==========================================
  const fetchProducts = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('products')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.error('خطأ في جلب البيانات:', error.message);
    } else {
      setProducts(data || []);
    }
    setLoading(false);
  };

  useEffect(() => {
    const initialData = async () => {
      // 1. الحصول على بيانات المستخدم الحالي المسجل الدخول
      const { data: { user }, error: userError } = await supabase.auth.getUser();

      if (userError || !user) {
        console.error('المستخدم غير مسجل الدخول');
        return;
      }

      const { data: store } = await supabase
        .from('stores')
        .select('id')
        .eq('owner_id', user?.id)
        .single();

      if (store) {
        setStoreId(store.id);
      }

      fetchProducts();
    }

    initialData();

  }, []);

  // حالات المودالات
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);

  // البيانات المحددة
  const [selectedProduct, setSelectedProduct] = useState<ProductFormData | null>(null);
  const [deletingProductId, setDeletingProductId] = useState<string | null>(null);

  // عند الضغط على "إضافة منتج"
  const handleOpenAddModal = () => {
    setSelectedProduct(null);
    setIsProductModalOpen(true);
  };

  // عند الضغط على "تعديل منتج"
  const handleOpenEditModal = (product: ProductFormData) => {
    setSelectedProduct(product);
    setIsProductModalOpen(true);
  };

  // عند الضغط على "حذف منتج"
  const handleOpenDeleteModal = (id: string) => {
    setDeletingProductId(id);
    setIsDeleteModalOpen(true);
  };

  // معالجة حفظ / إضافة المنتج في قاعدة البيانات
  const handleSaveProduct = async (data: ProductFormData) => {
    if (data?.id) {
      // Edit the Product 
      const { error } = await supabase
        .from('products')
        .update({
          name: data.name,
          price: data.price,
          stock: data.stock,
          description: data.description,
          image_url: data.image,
        })
        .eq('id', selectedProduct?.id);

      if (error) {
        console.error('خطأ في التعديل:', error.message);
      } else {
        await fetchProducts(); // تحديث البيانات فورًا بعد التعديل
      }

    } else {

      // Create a new one 
      const { error } = await supabase
        .from('products')
        .insert([
          {
            store_id: storeId,
            name: data.name,
            price: data.price,
            stock: data.stock,
            description: data.description,
            image_url: data.image,
          },
        ]);

      if (error) {
        console.error('خطأ في الإضافة:', error.message);
      } else {
        await fetchProducts(); // تحديث البيانات فورًا بعد الإضافة
      }

      console.log('Sending data to API:', data);
    }

    setIsProductModalOpen(false);
  }

  // معالجة الحذف
  const handleConfirmDelete = async () => {

    if (!deletingProductId || !storeId) return;

    const { error } = await supabase
      .from('products')
      .delete()
      .eq('id', deletingProductId)
      .eq('store_id', storeId);

      if (error) {
        console.error('خطأ في الحذف:', error.message);
      } else {
        await fetchProducts(); 
      }

    console.log('Deleting product ID:', deletingProductId);
    setIsDeleteModalOpen(false);
  };

  return (
    <AppShell active="/dashboard/products">
      <div className="p-5 pb-24 md:p-9">
        <div className="flex flex-wrap justify-between gap-4">
          <div>
            <h1 className="text-3xl font-black">المنتجات</h1>
            <p className="mt-2 text-sm text-slate-500">أدر كتالوج متجرك الذي يراه عملاؤك.</p>
          </div>
          <Button
            // onClick={() => setItems([...items, { id: 0, name: "منتج جديد", price: "0 ر.س", stock: 0, icon: "📦" }])}>
            onClick={() => handleOpenAddModal()}>
            <Plus size={18} /> إضافة منتج
          </Button>
        </div>
        <div className="mt-7 flex max-w-md items-center gap-2 rounded-xl border bg-white px-3">
          <Search size={18} className="text-slate-400" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="ابحث عن منتج"
            className="h-11 w-full outline-none"
          />
        </div>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {products
            .filter(i => i.name.includes(search))
            .map((p: ProductFormData, i) => (
              <Card key={i} className="p-5">
                <div className="flex justify-between">
                  <span className="grid h-14 w-14 place-items-center rounded-xl bg-rose-50 text-3xl">{p.image}</span>
                  <button
                    onClick={() => handleOpenDeleteModal(p.id)}
                    className="text-xs font-bold text-rose-500">
                    حذف
                  </button>
                  <button
                    onClick={() => handleOpenEditModal(p)}
                    className="text-xs font-bold text-blue-500">
                    تعديل
                  </button>
                </div>
                <h2 className="mt-5 font-black">{p.name}</h2>
                <p className="mt-1 font-bold text-emerald-600">{p.price} رس</p>
                <h2 className="mt-1 font-bold text-emerald-600">{p.description}</h2>
                <div className="mt-4 border-t pt-3 text-xs text-slate-500">
                  المخزون: <b className={p.stock < 4 ? "text-amber-600" : "text-slate-700"}>{p.stock} قطعة</b>
                </div>
              </Card>
            ))}

          {/* مودال النموذج (إضافة / تعديل) */}
          <ProductFormModal
            isOpen={isProductModalOpen}
            onClose={() => setIsProductModalOpen(false)}
            onSubmit={handleSaveProduct}
            initialData={selectedProduct}
          />

          {/* مودال تأكيد الحذف */}
          <ConfirmationModal
            isOpen={isDeleteModalOpen}
            onClose={() => setIsDeleteModalOpen(false)}
            onConfirm={handleConfirmDelete}
            title="تأكيد حذف المنتج"
            description="هل أنت أصلًا متأكد من حذف هذا المنتج؟ لن تتمكن من استرجاع البيانات بعد الحذف."
            confirmText="نعم، احذف"
            variant="danger"
          />
        </div>
      </div>
    </AppShell>
  );
}
