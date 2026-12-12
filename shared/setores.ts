/**
 * Setores vêm em português da B3 e da CVM. A chave da tradução é o próprio nome, sem acento nem
 * pontuação: "Petróleo, Gás e Biocombustíveis" → petroleo-gas-e-biocombustiveis.
 */
export function chaveSetor(nome: string): string {
  return nome.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

/** "Emp. Adm. Part. - Energia Elétrica" (cadastro da CVM) é a holding daquele setor */
export function separarHolding(nome: string): { holding: boolean, setor: string } {
  const m = /^Emp\. Adm\. Part\.\s*-\s*(.+)$/.exec(nome)
  return m ? { holding: true, setor: m[1]! } : { holding: false, setor: nome }
}
