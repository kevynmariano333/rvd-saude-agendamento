// Até onde um arquivo enviado pela tela pode ir.
//
// O arquivo viaja em base64, que ocupa 4/3 do tamanho original. O limite que a
// pessoa entende é o do arquivo, em MB; o servidor confere o texto em base64.
// Os dois números saem daqui, para a tela e o servidor nunca discordarem.

/** O maior PDF que uma nota de serviço aceita. */
export const PDF_DA_NOTA_DE_SERVICO_MB = 25;

/** Quantos caracteres de base64 um arquivo de `mb` megabytes ocupa. */
export function base64Maximo(mb: number): number {
  return Math.ceil((mb * 1024 * 1024) / 3) * 4;
}

/** O arquivo cabe no limite? */
export function cabeNoLimite(bytes: number, mb: number): boolean {
  return bytes <= mb * 1024 * 1024;
}
