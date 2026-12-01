export type Role = 'OWNER' | 'MANAGER' | 'STAFF' | 'ADMIN' | 'PLATFORM_STAFF'
export type PaymentMethodType = 'IBAN' | 'EXPRESS' | 'OTHER'
export interface PaymentMethod { id?: number; key?: string; method_type: PaymentMethodType; label: string; value: string; account_holder?: string | null; sort_order?: number }
export interface User { id: number; name: string; email: string; role: Role; status?: 'ACTIVE' | 'BLOCKED'; admin_permissions?: string[]; company_owner_id?: number | null; can_view_dashboard?: boolean; can_manage_menus?: boolean; can_manage_orders?: boolean; can_view_reports?: boolean; company_name?: string | null; company_logo_url?: string | null; avatar_url?: string | null; offers_delivery?: boolean; accepts_cash?: boolean; accepts_postpaid?: boolean; payment_instructions?: string | null; qr_shared?: boolean }
export interface Plan { id: number; name: string; slug: string; description: string; price: string | number; currency: string; max_menus: number | null; is_active?: boolean; subscriptions?: number }
export interface Subscription extends Plan { plan_id: number; menus_used: number; status: string }
export interface Menu { id: number; name: string; slug: string; description?: string; logo_url?: string; cover_url?: string; video_url?: string; phone?: string; address?: string; is_published: boolean; product_count?: number }
export interface MenuCategory { id: number; name: string; description?: string; sort_order: number }
export interface MenuItem { id: number; name: string; description?: string; price: number | string; image_url?: string; category_id?: number | null; is_available: boolean; sort_order: number }
export interface UpgradeRequest { id: number; status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED'; current_plan: string; requested_plan: string; price: number; currency: string; payment_method_label?: string | null; has_proof?: boolean; message?: string; admin_note?: string; created_at: string }
export interface ApiError { statusCode: number; code: string; message: string }
