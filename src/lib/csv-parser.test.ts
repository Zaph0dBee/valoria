import { describe, expect, it } from 'vitest';
import { parseCSV } from './csv-parser';

const simple = (r: { occurred_on: string; amount: number; kind: string; description: string }) =>
  [r.occurred_on, r.amount, r.kind, r.description];

describe('parseCSV', () => {
  it('cabeçalho simples com ponto e vírgula', () => {
    const { rows, errors } = parseCSV('Data;Descrição;Valor\n01/11/2026;Mercado;-12,34\n02/11/2026;Salário;5.000,00\n');
    expect(errors).toEqual([]);
    expect(rows.map(simple)).toEqual([
      ['2026-11-01', 12.34, 'despesa', 'Mercado'],
      ['2026-11-02', 5000, 'receita', 'Salário'],
    ]);
  });

  it('linhas de título antes da tabela, Saldo ignorado e linhas de saldo puladas (Inter/Itaú)', () => {
    const csv = [
      'Extrato Conta Corrente',
      'Conta ;123456',
      'Período ;01/11/2026 a 30/11/2026',
      '',
      'Data Lançamento;Histórico;Descrição;Valor;Saldo',
      '01/11/2026;SALDO ANTERIOR;;0,00;1.000,00',
      '03/11/2026;Pix enviado;Fulano de Tal;-150,00;850,00',
      '04/11/2026;Pix recebido;Cliente X;300,50;1.150,50',
    ].join('\n');
    const { rows } = parseCSV(csv);
    expect(rows.map(simple)).toEqual([
      ['2026-11-03', 150, 'despesa', 'Pix enviado - Fulano de Tal'],
      ['2026-11-04', 300.5, 'receita', 'Pix recebido - Cliente X'],
    ]);
  });

  it('Banco do Brasil: valor sem sinal + coluna Entrada/Saída, nº documento não vira valor', () => {
    const csv = [
      '"Data","Lançamento","Detalhes","Nº documento","Valor","Tipo Lançamento"',
      '"01/11/2026","Saldo Anterior","","","1000,00","Entrada"',
      '"05/11/2026","Pix - Enviado","05/11 10:00 Maria","123456","80,00","Saída"',
      '"06/11/2026","Pix - Recebido","06/11 João","654321","200,00","Entrada"',
      '"30/11/2026","S A L D O","","","1120,00","Entrada"',
    ].join('\n');
    const { rows } = parseCSV(csv);
    expect(rows.map(simple)).toEqual([
      ['2026-11-05', 80, 'despesa', 'Pix - Enviado - 05/11 10:00 Maria'],
      ['2026-11-06', 200, 'receita', 'Pix - Recebido - 06/11 João'],
    ]);
  });

  it('débito e crédito em colunas separadas (débito com ou sem sinal)', () => {
    const csv = 'Data,Histórico,Débito,Crédito\n2026-11-01,Luz,-90.10,\n2026-11-02,Aluguel,1500.00,\n2026-11-03,Venda,,250.00\n';
    expect(parseCSV(csv).rows.map(simple)).toEqual([
      ['2026-11-01', 90.1, 'despesa', 'Luz'],
      ['2026-11-02', 1500, 'despesa', 'Aluguel'],
      ['2026-11-03', 250, 'receita', 'Venda'],
    ]);
  });

  it('sem cabeçalho: acha data, valor e descrição pelo conteúdo', () => {
    const csv = '05/11/2026\tPADARIA DO ZE\t-23,90\t976,10\n06/11/2026\tTED RECEBIDA EMPRESA\t1.200,00\t2.176,10\n';
    expect(parseCSV(csv).rows.map(simple)).toEqual([
      ['2026-11-05', 23.9, 'despesa', 'PADARIA DO ZE'],
      ['2026-11-06', 1200, 'receita', 'TED RECEBIDA EMPRESA'],
    ]);
  });

  it('pula linhas de total, mas não lojas que começam com "Total"', () => {
    const csv = [
      'Data;Descrição;Valor',
      '05/11/2026;TOTAL ATACADO;-320,00',
      '06/11/2026;Total Pass;-129,90',
      '06/11/2026;Total;-449,90',
      '06/11/2026;Total do dia;-449,90',
      '30/11/2026;TOTAL GERAL;-449,90',
      '30/11/2026;Total de saídas;-449,90',
      '30/11/2026;Total créditos;0,01',
      '30/11/2026;Total do período:;-449,89',
      '30/11/2026;Total: R$ 449,89;-449,89',
    ].join('\n');
    expect(parseCSV(csv).rows.map((r) => r.description)).toEqual(['TOTAL ATACADO', 'Total Pass']);
  });

  it('pula linhas de saldo, mas não lojas como "Sal do Mar" e "Balance Academia"', () => {
    const csv = [
      'Data;Descrição;Valor',
      '05/11/2026;SAL DO MAR RESTAURANTE;-80,00',
      '06/11/2026;BALANCE ACADEMIA;-99,90',
      '06/11/2026;Saldo do dia;-179,90',
      '30/11/2026;S A L D O;1.000,00',
      '30/11/2026;Balance:;1.000,00',
      '30/11/2026;BALANCE;1.000,00',
    ].join('\n');
    expect(parseCSV(csv).rows.map((r) => r.description)).toEqual(['SAL DO MAR RESTAURANTE', 'BALANCE ACADEMIA']);
  });

  it('valor com sufixo C/D, ano com 2 dígitos e hora junto da data', () => {
    const csv = 'dt;memo;valor\n05/11/26 14:30;Farmácia;45,00 D\n06/11/26;Estorno;45,00 C\n';
    expect(parseCSV(csv).rows.map(simple)).toEqual([
      ['2026-11-05', 45, 'despesa', 'Farmácia'],
      ['2026-11-06', 45, 'receita', 'Estorno'],
    ]);
  });

  it('data americana mm/dd/yyyy quando o dia passa de 12', () => {
    const csv = 'Date,Description,Amount\n11/25/2026,Coffee,-4.50\n11/03/2026,Refund,10.00\n';
    expect(parseCSV(csv).rows.map((r) => r.occurred_on)).toEqual(['2026-11-25', '2026-11-03']);
  });

  it('Nubank conta: identificador (UUID) não vira descrição', () => {
    const csv = 'Data,Valor,Identificador,Descrição\n01/11/2026,-50.00,6543a1b2-c3d4-4e5f-a6b7-c8d9e0f1a2b3,Transferência enviada pelo Pix - Fulano\n';
    expect(parseCSV(csv).rows.map(simple)).toEqual([
      ['2026-11-01', 50, 'despesa', 'Transferência enviada pelo Pix - Fulano'],
    ]);
  });

  it('erros claros quando não há data ou valor', () => {
    expect(parseCSV('nome;idade\nAna;30\n').errors[0]).toMatch(/coluna de datas/);
    expect(parseCSV('data;descricao\n01/11/2026;Mercado\n').errors[0]).toMatch(/coluna de valores/);
  });
});
