'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { descriptionKey } from '@/lib/description-key';

const RuleSchema = z.object({
  profile_id: z.string().uuid(),
  text: z.string().max(200),
  category_id: z.string().uuid(),
  subcategory_id: z.string().uuid().nullable().optional(),
});

export async function createCategoryRule(input: {
  profile_id: string;
  text: string;
  category_id: string;
  subcategory_id?: string | null;
}): Promise<{ ok: true; pattern: string } | { error: string }> {
  const parsed = RuleSchema.safeParse(input);
  if (!parsed.success) return { error: 'Regra inválida' };
  const pattern = descriptionKey(parsed.data.text);
  if (pattern.length < 2) return { error: 'Escreva pelo menos 2 letras do trecho da descrição' };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'Não autenticado' };

  const { data: category, error: catError } = await supabase
    .from('categories')
    .select('id, archived')
    .eq('id', parsed.data.category_id)
    .eq('user_id', user.id)
    .eq('profile_id', parsed.data.profile_id)
    .maybeSingle();
  if (catError) return { error: catError.message };
  if (!category || category.archived) return { error: 'Categoria inválida para este perfil' };

  if (parsed.data.subcategory_id) {
    const { data: sub, error: subError } = await supabase
      .from('subcategories')
      .select('id')
      .eq('id', parsed.data.subcategory_id)
      .eq('category_id', parsed.data.category_id)
      .eq('archived', false)
      .maybeSingle();
    if (subError) return { error: subError.message };
    if (!sub) return { error: 'Subcategoria inválida para esta categoria' };
  }

  const { error } = await supabase.from('category_rules').upsert(
    {
      user_id: user.id,
      profile_id: parsed.data.profile_id,
      pattern,
      category_id: parsed.data.category_id,
      subcategory_id: parsed.data.subcategory_id ?? null,
    },
    { onConflict: 'profile_id,pattern' },
  );
  if (error) return { error: error.message };

  revalidatePath('/categorias');
  revalidatePath('/importar');
  return { ok: true, pattern };
}

export async function deleteCategoryRule(id: string): Promise<{ ok: true } | { error: string }> {
  if (!z.string().uuid().safeParse(id).success) return { error: 'Regra inválida' };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'Não autenticado' };

  const { error } = await supabase.from('category_rules').delete().eq('id', id).eq('user_id', user.id);
  if (error) return { error: error.message };

  revalidatePath('/categorias');
  revalidatePath('/importar');
  return { ok: true };
}
