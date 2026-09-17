import { CookieOptions, createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'

export async function createClient() {
    const cookieStore = await cookies()
    const domain = process.env.NEXT_PUBLIC_COOKIE_DOMAIN || (process.env.NODE_ENV === 'development' ? 'localhost' : undefined)
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!

    return createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        key,
        {
            cookies: {
                getAll() {
                    return cookieStore.getAll()
                },
                setAll(cookiesToSet: {name: string, value: string, options: CookieOptions}[]) {
                    try {
                        cookiesToSet.forEach(({ name, value, options }) =>
                            cookieStore.set(name, value, {
                                ...options,
                                domain: domain,
                            })
                        )
                    } catch {
                        // يتم التغاضي عن الخطأ إذا نودي من Server Component لا يسمح باستبدال الكوكيز مباشرة
                    }
                },
            },
        }
    )
}