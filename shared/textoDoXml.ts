// O texto de dentro de uma tag de XML, como a pessoa deve ler.
//
// Alguns emissores escapam o "&" duas vezes: o nome sai "JOHNSON &amp;amp;
// JOHNSON" no arquivo, e uma decodificação só deixava "&amp;" na tela. Aqui a
// decodificação se repete até o texto parar de mudar (no máximo três vezes).

const ENTIDADES: Record<string, string> = { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" };

function umaPassada(texto: string): string {
  return texto.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (inteiro, nome: string) => {
    if (nome[0] === "#") {
      const codigo = nome[1] === "x" || nome[1] === "X" ? parseInt(nome.slice(2), 16) : parseInt(nome.slice(1), 10);
      return Number.isFinite(codigo) && codigo > 0 && codigo <= 0x10ffff ? String.fromCodePoint(codigo) : inteiro;
    }
    return ENTIDADES[nome.toLowerCase()] ?? inteiro;
  });
}

/** Tira o CDATA, desfaz as entidades (inclusive as escapadas duas vezes) e junta os espaços. */
export function textoDoXml(valor: string): string {
  let texto = valor.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  for (let passada = 0; passada < 3; passada++) {
    const decodificado = umaPassada(texto);
    if (decodificado === texto) break;
    texto = decodificado;
  }
  return texto.replace(/\s+/g, " ").trim();
}
