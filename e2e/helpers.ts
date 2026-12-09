import { expect, type Page } from '@playwright/test';

/** Sufixo único por execução, para identificar (e apagar) o que o teste criou. */
export const RUN_ID = `e2e-${Date.now().toString(36)}`;

/**
 * Abre uma tela do app e espera o título dela, para count() e setInputFiles não chegarem
 * antes da página real. (Não usar loading.tsx em (app): com ele a tela ficava duplicada no HTML.)
 */
export async function gotoApp(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator('main h1').first()).toBeVisible();
}

/** Abre o formulário de novo lançamento já com o tipo escolhido. */
export async function openNewTransaction(page: Page, kind: 'receita' | 'despesa' | 'reserva') {
  // Em lista: o lançamento novo aparece sem abrir o grupo da categoria.
  await page.goto(`/transacoes?new=1&kind=${kind}&vista=lista`);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Novo lançamento' })).toBeVisible();
  return dialog;
}

const acceptingPages = new WeakSet<Page>();

/** Aceita automaticamente os confirm() da página (registra uma única vez). */
export function acceptDialogs(page: Page) {
  if (acceptingPages.has(page)) return;
  acceptingPages.add(page);
  page.on('dialog', (d) => d.accept().catch(() => undefined));
}

/** Apaga, pela interface, todos os lançamentos cuja descrição contém `text`. */
export async function deleteTransactionsContaining(page: Page, text: string) {
  acceptDialogs(page);
  await gotoApp(page, `/transacoes?q=${encodeURIComponent(text)}`);
  const buttons = page.getByRole('button', { name: new RegExp(`^Apagar .*${escapeRegex(text)}`) });
  while ((await buttons.count()) > 0) {
    const before = await buttons.count();
    await buttons.first().click();
    await expect(buttons).toHaveCount(before - 1);
  }
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Apaga, pela interface, as regras automáticas cujo texto contém `text`. */
export async function deleteRulesContaining(page: Page, text: string) {
  acceptDialogs(page);
  await gotoApp(page, '/categorias');
  const buttons = page
    .getByRole('listitem')
    .filter({ hasText: new RegExp(escapeRegex(text), 'i') })
    .getByRole('button', { name: 'Excluir regra' });
  while ((await buttons.count()) > 0) {
    const before = await buttons.count();
    await buttons.first().click();
    await expect(buttons).toHaveCount(before - 1);
  }
}

/** Apaga, pela interface, as contas previstas cujo nome contém `text` (vencimento em novembro/2026). */
export async function deleteBillsContaining(page: Page, text: string) {
  acceptDialogs(page);
  // A lista precisa estar pronta antes de contar (count() não espera).
  await gotoApp(page, '/contas?y=2026&m=11');
  await page.waitForLoadState('networkidle');
  const menus = page.getByRole('button', { name: new RegExp(`^Ações de .*${escapeRegex(text)}`) });
  while ((await menus.count()) > 0) {
    const before = await menus.count();
    await menus.first().click();
    await page.getByRole('menuitem', { name: 'Excluir' }).click();
    // Com o menu aberto o resto da página fica oculto (aria-hidden) e a contagem daria 0 cedo demais.
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(menus).toHaveCount(before - 1);
  }
}
