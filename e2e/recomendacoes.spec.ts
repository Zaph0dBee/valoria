import { expect, test, type Page } from '@playwright/test';
import { RUN_ID, acceptDialogs, deleteTransactionsContaining, gotoApp } from './helpers';

// "Mantenho" é para sempre e a chave (streaming:netflix) não muda entre execuções: o teste roda numa
// empresa criada aqui e apagada no fim (o on delete cascade leva as decisões junto).
const COMPANY = `Empresa rec ${RUN_ID}`;

test.describe.configure({ mode: 'serial' });

async function switchProfile(page: Page, label: string | RegExp) {
  await page.getByRole('button', { name: /^Perfil: .*Trocar perfil$/ }).first().click();
  await page.getByRole('menuitem', { name: label }).click();
  await expect(page.getByTestId('active-profile').first()).toHaveText(label);
}

async function deleteCompanyByName(page: Page, name: string) {
  acceptDialogs(page);
  await gotoApp(page, '/empresas');
  const button = page.getByRole('button', { name: `Excluir ${name}` });
  if ((await button.count()) > 0) {
    await button.click();
    await expect(button).toHaveCount(0);
  }
}

async function createExpense(page: Page, description: string, date: string) {
  // Pela busca, a lista mostra o lançamento novo mesmo quando a data é de outro mês.
  await gotoApp(page, `/transacoes?q=${encodeURIComponent(description)}`);
  await page.getByRole('button', { name: 'Novo lançamento' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Despesa', exact: true }).click();
  await dialog.getByRole('combobox', { name: 'Categoria', exact: true }).click();
  await page.getByRole('option', { name: 'Marketing' }).click();
  await dialog.getByLabel('Data').fill(date);
  await dialog.getByLabel('Valor (R$)').fill('39,90');
  await dialog.getByLabel('Descrição').fill(description);
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Lançamento criado', { exact: true })).toBeVisible();
}

/** Dia 10 do mês `delta` meses antes do mês de `today` (YYYY-MM-DD). */
function day10(today: string, delta: number) {
  const [y, m] = today.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 - delta, 10)).toISOString().slice(0, 10);
}

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage({ storageState: 'e2e/.auth/user.json' });
  await gotoApp(page, '/empresas');
  await page.getByRole('button', { name: /Nova empresa|Cadastrar empresa/ }).first().click();
  await page.getByLabel('Nome da empresa').fill(COMPANY);
  await page.getByRole('button', { name: 'Cadastrar empresa' }).last().click();
  await expect(page.getByText('Empresa cadastrada', { exact: true })).toBeVisible();
  await page.close();
});

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage({ storageState: 'e2e/.auth/user.json' });
  try {
    // Lançamentos da empresa só aparecem nela ou no Consolidado: limpa a partir do Consolidado.
    await gotoApp(page, '/transacoes');
    await switchProfile(page, 'Consolidado').catch(() => undefined);
    await deleteTransactionsContaining(page, RUN_ID);
  } finally {
    // Mesmo se a limpeza dos lançamentos falhar, a empresa (e as decisões, em cascata) não pode sobrar.
    await switchProfile(page, 'Você (PF)').catch(() => undefined);
    await deleteCompanyByName(page, COMPANY);
    await page.close();
  }
});

test('recomendação de cortar Netflix: aparece, Mantenho some, Consolidado sem ação', async ({ page }) => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  await gotoApp(page, '/transacoes');
  await switchProfile(page, COMPANY);
  // Dois meses fechados com a mesma cobrança e uma no mês atual.
  await createExpense(page, `NETFLIX.COM ${RUN_ID} a`, day10(today, 2));
  await createExpense(page, `NETFLIX.COM ${RUN_ID} b`, day10(today, 1));
  await createExpense(page, `NETFLIX.COM ${RUN_ID} c`, today);

  const feito = { name: 'Feito: Cortar Netflix em Marketing' };
  const mantenho = { name: 'Mantenho: não cortar Netflix em Marketing' };

  // Painel: cartão com a pendente.
  await gotoApp(page, '/dashboard');
  const card = page.getByTestId('recommendations-card');
  await expect(card.getByRole('button', feito)).toBeVisible();
  await expect(card.getByRole('link', { name: 'ver todas' })).toHaveAttribute('href', `/transacoes?m=${today.slice(0, 7)}`);

  // /transacoes agrupado: a categoria avisa a recomendação; aberta, mostra Cortar na Netflix.
  await gotoApp(page, '/transacoes');
  const group = page.getByRole('button', { name: /^Marketing\b/ });
  const groupRow = group.locator('xpath=..');
  await expect(groupRow).toContainText('1 recomendação');
  await group.click();
  await expect(page.getByRole('button', feito)).toBeVisible();
  await page.getByRole('button', mantenho).click();
  await expect(page.getByText('Não vamos recomendar de novo', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', mantenho)).toHaveCount(0);
  await expect(groupRow).not.toContainText('recomendação');

  // Painel não mostra mais a Netflix.
  await gotoApp(page, '/dashboard');
  await expect(card).toBeVisible();
  await expect(card.getByRole('button', { name: /Netflix/ })).toHaveCount(0);
  await expect(card).toContainText('Nenhuma recomendação neste mês');

  // Consolidado: agrupado sem coluna de ação e sem cartão no Painel.
  await switchProfile(page, 'Consolidado');
  await expect(page.getByTestId('recommendations-card')).toHaveCount(0);
  await gotoApp(page, '/transacoes');
  // Outras empresas da conta de teste podem ter "Marketing" também: abre todos.
  const groups = page.getByRole('button', { name: /^Marketing\b/ });
  for (let i = 0; i < (await groups.count()); i++) await groups.nth(i).click();
  await expect(page.getByRole('row', { name: new RegExp(`NETFLIX\\.COM ${RUN_ID} c`) })).toBeVisible();
  await expect(page.getByRole('button', { name: /^(Feito|Mantenho):/ })).toHaveCount(0);
  await switchProfile(page, 'Você (PF)');
});
