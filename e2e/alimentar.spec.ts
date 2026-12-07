import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import {
  RUN_ID,
  deleteBillsContaining,
  deleteRulesContaining,
  deleteTransactionsContaining,
} from './helpers';

const FIXTURE = path.join(__dirname, 'fixtures', 'extrato-br.csv');
const SUPERMARKET = 'SUPERMERCADO EXEMPLO (teste)';
const ELECTRIC = 'CONTA DE LUZ (teste)';
const BILL = `Conta e2e-${RUN_ID}`;

// Limpeza garantida, mesmo se o teste falhar no meio.
test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.project.name !== 'desktop') return;
  await deleteTransactionsContaining(page, RUN_ID);
  await deleteTransactionsContaining(page, ELECTRIC);
  await deleteRulesContaining(page, 'SUPERMERCADO EXEMPLO');
  await deleteBillsContaining(page, RUN_ID);
});

async function uploadFixture(page: Page) {
  await page.goto('/importar');
  await page.locator('input[type=file]').setInputFiles(FIXTURE);
  await expect(page.getByText(SUPERMARKET)).toBeVisible();
}

const reviewRow = (page: Page, description: string) => page.getByRole('row').filter({ hasText: description });

async function createBill(page: Page, name: string, amount: string, day: string) {
  await page.goto('/contas?y=2026&m=11');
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
  const row = reviewRow(page, SUPERMARKET);
  await row.getByRole('combobox').nth(1).click(); // 0 = Tipo, 1 = Categoria
  await page.getByRole('option').first().click();
  await row.getByLabel(`Trecho da regra: ${SUPERMARKET}`).fill('SUPERMERCADO EXEMPLO');
  await row.getByRole('button', { name: 'Criar regra' }).click();
  await expect(page.getByText('Regra criada', { exact: true })).toBeVisible();

  // Cancela (não grava) e importa de novo: a regra sugere a categoria.
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await uploadFixture(page);
  await expect(reviewRow(page, SUPERMARKET).getByText('regra', { exact: true })).toBeVisible();
});

test('trocar o perfil do extrato recalcula as sugestões', async ({ page }) => {
  await uploadFixture(page);
  const profile = page.getByRole('combobox', { name: 'De quem é este extrato?' });
  test.skip((await profile.count()) === 0, 'conta de teste sem empresa');
  const current = (await profile.textContent())?.trim();
  await profile.click();
  await page.getByRole('option').filter({ hasNotText: current ?? '' }).first().click();
  // Categorias e selos da PF não valem para a empresa.
  await expect(page.getByText('histórico', { exact: true })).toHaveCount(0);
  await expect(page.getByText('regra', { exact: true })).toHaveCount(0);
});

test('inverter sinais', async ({ page }) => {
  await uploadFixture(page);
  const tipo = page.getByRole('combobox', { name: `Tipo: ${SUPERMARKET}` });
  await expect(tipo).toHaveText('Despesa');
  await page.getByRole('button', { name: 'Inverter sinais' }).click();
  await expect(tipo).toHaveText('Receita');
});

test('conta prevista casa com o extrato', async ({ page }) => {
  await createBill(page, BILL, '1.234,56', '10');

  await uploadFixture(page);
  // Só a linha da conta de luz entra, para não gravar o resto da fixture.
  for (const other of ['PIX RECEBIDO CLIENTE (teste)', SUPERMARKET]) {
    await page.getByRole('button', { name: `Remover ${other} da importação` }).click();
  }
  await expect(reviewRow(page, ELECTRIC).getByText(`Conta: ${BILL}`)).toBeVisible();
  await page.getByRole('button', { name: 'Importar 1' }).click();
  await expect(page.getByText('1 lançamentos importados', { exact: true })).toBeVisible();

  await page.goto('/contas?y=2026&m=11');
  await expect(billCard(page, BILL)).toContainText('Paga');
});

test('marcar como paga à mão e desligar', async ({ page }) => {
  await createBill(page, BILL, '87,65', '20');
  await expect(billCard(page, BILL)).toContainText('Atrasada');

  await billCard(page, BILL).getByRole('link', { name: 'Marcar como paga' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/Pago como: /)).toBeVisible();
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Lançamento criado', { exact: true })).toBeVisible();

  await page.goto('/contas?y=2026&m=11');
  await expect(billCard(page, BILL)).toContainText('Paga');

  await page.goto('/transacoes');
  await page.getByRole('button', { name: `Editar ${BILL}` }).click();
  const edit = page.getByRole('dialog');
  await edit.getByRole('button', { name: 'desligar' }).click();
  await edit.getByRole('button', { name: 'Atualizar' }).click();
  await expect(page.getByText('Lançamento atualizado', { exact: true })).toBeVisible();

  await page.goto('/contas?y=2026&m=11');
  await expect(billCard(page, BILL)).toContainText('Atrasada');
});
