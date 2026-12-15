/**
 * Saiu uma versão do RVDlog+ mais nova que a desta tela aberta?
 *
 * Quem deixa o sistema aberto o dia todo continua com a tela da hora em que
 * abriu: uma mensagem nova do servidor aparecia no formato antigo. As duas
 * versões são o commit da Railway, a da tela gravada na build e a do servidor
 * perguntada a cada poucos minutos. Sem uma das duas — rodando fora da
 * Railway — não há como comparar, e a faixa não aparece.
 */
export function haVersaoNova(versaoDaTela: string, versaoNoAr: string | null | undefined): boolean {
  if (!versaoNoAr || !versaoDaTela || versaoDaTela === "desenvolvimento") return false;
  return versaoNoAr !== versaoDaTela;
}
