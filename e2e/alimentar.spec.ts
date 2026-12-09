import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  RUN_ID,
  deleteBillsContaining,
  deleteRulesContaining,
  deleteTransactionsContaining,
  gotoApp,
} from './helpers';

// Descrições com o RUN_ID: a conta de teste guarda cópias antigas das linhas, que viriam como "já existe".
const FIXTURE = {
  name: `extrato-${RUN_ID}.csv`,
  mimeType: 'text/csv',
  buffer: Buffer.from(
    readFileSync(path.join(__dirname, 'fixtures', 'extrato-br.csv'), 'latin1').replace(/\(teste\)/g, RUN_ID),
    'latin1',
  ),
};
const INCOME = `PIX RECEBIDO CLIENTE ${RUN_ID}`;
const SUPERMARKET = `SUPERMERCADO EXEMPLO ${RUN_ID}`;
const ELECTRIC = `CONTA DE LUZ ${RUN_ID}`;

// Limpeza garantida, mesmo se o teste falhar no meio.
test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.project.name !== 'desktop') return;
  await deleteTransactionsContaining(page, RUN_ID);
  // A regra guarda o trecho sem números nem pontuação ("supermercado exemplo e e …").
  await deleteRulesContaining(page, 'supermercado exemplo');
  await deleteBillsContaining(page, RUN_ID);
});

async function uploadFixture(page: Page) {
  await gotoApp(page, '/importar');
  await page.locator('input[type=file]').setInputFiles(FIXTURE);
  await expect(page.getByText(SUPERMARKET)).toBeVisible();
  await suggestionsSettled(page);
}

/** "Inverter sinais" fica desabilitado enquanto as sugestões estão a caminho. */
const suggestionsSettled = (page: Page) =>
  expect(page.getByRole('button', { name: 'Inverter sinais' })).toBeEnabled();

/** Escolhe a 1ª categoria do supermercado e cria a regra; depois cancela a importação. */
async function createSupermarketRule(page: Page) {
  const row = reviewRow(page, SUPERMARKET);
  await row.getByRole('combobox').nth(1).click(); // 0 = Tipo, 1 = Categoria
  await page.getByRole('option').first().click();
  await row.getByLabel(`Trecho da regra: ${SUPERMARKET}`).fill(SUPERMARKET);
  await row.getByRole('button', { name: 'Criar regra' }).click();
  await expect(page.getByText('Regra criada', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Cancelar' }).click();
}

const reviewRow = (page: Page, description: string) => page.getByRole('row').filter({ hasText: description });

async function createBill(page: Page, name: string, amount: string, day: string) {
  await gotoApp(page, '/contas?y=2026&m=11');
  await page.getByRole('button', { name: 'Nova conta' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Nome').fill(name);
  await dialog.getByLabel('Valor (R$)').fill(amount);
  await dialog.getByLabel('Dia do mês').fill(day);
  await dialog.getByLabel('Começa em').fill('2026-11');
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Conta cadastrada', { exact: true })).toBeVisible();
}

const billCard = (page: Page, name: string) =>
  page.getByText(name, { exact: true }).locator('xpath=ancestor::div[contains(@class,"p-4")][1]');

test('regra criada na importação vale na próxima', async ({ page }) => {
  await uploadFixture(page);
  await createSupermarketRule(page);
  await uploadFixture(page);
  await expect(reviewRow(page, SUPERMARKET).getByText('regra', { exact: true })).toBeVisible();
});

test('trocar o perfil do extrato recalcula as sugestões', async ({ page }) => {
  await uploadFixture(page);
  const profile = page.getByRole('combobox', { name: 'De quem é este extrato?' });
  test.skip((await profile.count()) === 0, 'conta de teste sem empresa');
  await createSupermarketRule(page);
  await uploadFixture(page);
  const badge = reviewRow(page, SUPERMARKET).getByText('regra', { exact: true });
  await expect(badge).toBeVisible();

  const current = (await profile.textContent())?.trim();
  await profile.click();
  await page.getByRole('option').filter({ hasNotText: current ?? '' }).first().click();
  await suggestionsSettled(page);
  // A regra é da PF: não vale para a empresa.
  await expect(badge).toHaveCount(0);
});

test('inverter sinais', async ({ page }) => {
  await uploadFixture(page);
  const tipo = page.getByRole('combobox', { name: `Tipo: ${SUPERMARKET}` });
  await expect(tipo).toHaveText('Despesa');
  await page.getByRole('button', { name: 'Inverter sinais' }).click();
  await expect(tipo).toHaveText('Receita');
});

test('conta prevista casa com o extrato', async ({ page }) => {
  const BILL = `Conta luz ${RUN_ID}`;
  await createBill(page, BILL, '1.234,56', '10');

  await uploadFixture(page);
  // Só a linha da conta de luz entra, para não gravar o resto da fixture.
  for (const other of [INCOME, SUPERMARKET]) {
    await page.getByRole('button', { name: `Remover ${other} da importação` }).click();
  }
  await expect(reviewRow(page, ELECTRIC).getByText(`Conta: ${BILL}`)).toBeVisible();
  await page.getByRole('button', { name: 'Importar 1' }).click();
  await expect(page.getByText('1 lançamento importado', { exact: true })).toBeVisible();

  await gotoApp(page, '/contas?y=2026&m=11');
  await expect(billCard(page, BILL)).toContainText('Paga');
});

test('marcar como paga à mão e desligar', async ({ page }) => {
  const BILL = `Conta manual ${RUN_ID}`;
  await createBill(page, BILL, '87,65', '20');
  await expect(billCard(page, BILL)).toContainText('Atrasada');

  await billCard(page, BILL).getByRole('link', { name: 'Marcar como paga' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/Pago como: /)).toBeVisible();
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Lançamento criado', { exact: true })).toBeVisible();

  await gotoApp(page, '/contas?y=2026&m=11');
  await expect(billCard(page, BILL)).toContainText('Paga');

  // Pela busca: "Marcar como paga" grava a data de hoje, não a de novembro.
  await gotoApp(page, `/transacoes?q=${encodeURIComponent(BILL)}`);
  await page.getByRole('button', { name: `Editar ${BILL}` }).click();
  const edit = page.getByRole('dialog');
  await edit.getByRole('button', { name: 'desligar' }).click();
  await edit.getByRole('button', { name: 'Atualizar' }).click();
  await expect(page.getByText('Lançamento atualizado', { exact: true })).toBeVisible();

  await gotoApp(page, '/contas?y=2026&m=11');
  await expect(billCard(page, BILL)).toContainText('Atrasada');
});
