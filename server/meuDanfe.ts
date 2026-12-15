// A integração com a API v2 do Meu Danfe (https://meudanfe.com.br/documentacao).
//
// Só o administrador usa, por uma tela própria. O que ela faz:
//   - converte o XML de qualquer documento fiscal em PDF (grátis);
//   - busca uma NF-e pela chave de acesso na Receita (R$ 0,03 por busca,
//     grátis quando a nota já está na conta do Meu Danfe);
//   - baixa o PDF e o XML de uma nota já buscada (grátis).
//
// A chave da API fica só na variável MEUDANFE_API_KEY do Railway. Nada daqui
// escreve no SIAL nem no banco do portal: é consulta e conversão.

export const BASE_DO_MEU_DANFE = "https://api.meudanfe.com.br/v2";

/** Os layouts de PDF que a API gera. "da" é o DANFE/DACTE completo. */
export const MODELOS_DE_PDF = ["da", "simplified", "label", "retail"] as const;
export type ModeloDePdf = (typeof MODELOS_DE_PDF)[number];

/** O formato que a API aceita: a partir do CNPJ alfanumérico, as posições 7 a 18 podem ter letras. */
const FORMATO_DA_CHAVE = /^[0-9]{6}[A-Z0-9]{12}[0-9]{26}$/;

/** O tempo mínimo entre duas chamadas para a mesma chave: menos de 1 s bloqueia a conta. */
const INTERVALO_POR_CHAVE_MS = 1_500;
const TEMPO_LIMITE_MS = 45_000;

export type ArquivoDoMeuDanfe = { name: string; type: string; format: string; data: string };
export type BuscaDoMeuDanfe = { value: string; type: string; status: "WAITING" | "SEARCHING" | "NOT_FOUND" | "OK" | "ERROR"; statusMessage: string };

/** Erro com a mensagem pronta para mostrar na tela, e o status HTTP que o Meu Danfe devolveu. */
export class ErroDoMeuDanfe extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ErroDoMeuDanfe";
  }
}

/** A chave da API, lida na hora: trocar a variável no Railway vale no próximo deploy. */
function chaveDaApi(): string {
  return (process.env.MEUDANFE_API_KEY ?? "").trim();
}

export function meuDanfeConfigurado(): boolean {
  return Boolean(chaveDaApi());
}

/**
 * A chave de acesso como a API espera: só letras e números, em maiúsculas,
 * sem o "NFe" que alguns XML põem na frente. Nulo quando não é uma chave.
 */
export function chaveDeAcessoLimpa(texto: string): string | null {
  const limpa = texto.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^(NFE|CTE)/, "");
  return FORMATO_DA_CHAVE.test(limpa) ? limpa : null;
}

const ultimaChamadaPorChave = new Map<string, number>();

/**
 * Espera a vez de uma chave.
 *
 * A documentação avisa: a mesma chave pedida duas vezes em menos de um
 * segundo bloqueia a conta e o IP. Dois cliques seguidos no botão não podem
 * custar isso.
 */
async function aguardarVezDaChave(chave: string) {
  const agora = Date.now();
  const ultima = ultimaChamadaPorChave.get(chave) ?? 0;
  const espera = ultima + INTERVALO_POR_CHAVE_MS - agora;
  ultimaChamadaPorChave.set(chave, Math.max(agora, ultima + INTERVALO_POR_CHAVE_MS));
  if (espera > 0) await new Promise(resolve => setTimeout(resolve, espera));
}

/** Só para os testes: esquece o histórico de chamadas por chave. */
export function esquecerChamadasRecentes() {
  ultimaChamadaPorChave.clear();
}

function mensagemDoErro(status: number, contexto: "chave" | "xml"): string {
  switch (status) {
    case 400:
      return contexto === "xml"
        ? "O Meu Danfe não aceitou o XML: está vazio, inválido ou é de um tipo de documento que ele não converte."
        : "O Meu Danfe não aceitou a chave de acesso. Confira os 44 dígitos.";
    case 401:
      return "O Meu Danfe não aceitou a chave da API. Confira a variável MEUDANFE_API_KEY no Railway.";
    case 402:
      return "Saldo insuficiente no Meu Danfe. Adicione créditos na Área do Cliente para buscar notas pela chave.";
    case 403:
      return "A chave da API do Meu Danfe foi substituída. Gere uma nova na Área do Cliente e atualize a variável MEUDANFE_API_KEY.";
    case 404:
      return "Esta nota ainda não está na conta do Meu Danfe. Busque pela chave antes de baixar.";
    case 500:
      return contexto === "xml"
        ? "O Meu Danfe não conseguiu gerar o PDF deste XML. Tente de novo mais tarde."
        : "O Meu Danfe não conseguiu atender agora. Confira a chave e tente de novo mais tarde.";
    default:
      return `O Meu Danfe respondeu com erro ${status}. Tente de novo mais tarde.`;
  }
}

async function chamar<T>(caminho: string, init: RequestInit, contexto: "chave" | "xml"): Promise<T> {
  const chave = chaveDaApi();
  if (!chave) {
    throw new ErroDoMeuDanfe(503, "A integração com o Meu Danfe não está configurada: falta a variável MEUDANFE_API_KEY no Railway.");
  }
  let resposta: Response;
  try {
    resposta = await fetch(`${BASE_DO_MEU_DANFE}${caminho}`, {
      ...init,
      headers: { Accept: "application/json", ...(init.headers as Record<string, string> | undefined), "Api-Key": chave },
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
  } catch (erro) {
    console.error("[Meu Danfe] falha de conexão:", erro);
    throw new ErroDoMeuDanfe(502, "Não foi possível falar com o Meu Danfe agora. Tente de novo em alguns minutos.");
  }
  if (!resposta.ok) throw new ErroDoMeuDanfe(resposta.status, mensagemDoErro(resposta.status, contexto));
  return (await resposta.json()) as T;
}

/** Converte o XML em PDF no layout pedido. Grátis. */
export async function converterXmlEmPdf(xml: string, modelo: ModeloDePdf = "da"): Promise<ArquivoDoMeuDanfe> {
  return chamar<ArquivoDoMeuDanfe>(`/fd/convert/xml-to-${modelo}`, { method: "POST", headers: { "Content-Type": "text/plain; charset=utf-8" }, body: xml }, "xml");
}

/**
 * Busca a NF-e na Receita e a guarda na conta do Meu Danfe.
 *
 * Cobra R$ 0,03 por busca, salvo nota que já está na conta. Chamar de novo a
 * mesma chave consulta o andamento: WAITING e SEARCHING ainda estão na fila.
 */
export async function buscarNotaPelaChave(chave: string): Promise<BuscaDoMeuDanfe> {
  await aguardarVezDaChave(chave);
  return chamar<BuscaDoMeuDanfe>(`/fd/add/${chave}`, { method: "PUT" }, "chave");
}

/** O PDF de uma nota que já está na conta do Meu Danfe. Grátis. */
export async function baixarPdfDaNota(chave: string, modelo: ModeloDePdf = "da"): Promise<ArquivoDoMeuDanfe> {
  await aguardarVezDaChave(chave);
  return chamar<ArquivoDoMeuDanfe>(`/fd/get/${modelo}/${chave}`, { method: "GET" }, "chave");
}

/** O XML de uma nota que já está na conta do Meu Danfe. Grátis. */
export async function baixarXmlDaNota(chave: string): Promise<ArquivoDoMeuDanfe> {
  await aguardarVezDaChave(chave);
  return chamar<ArquivoDoMeuDanfe>(`/fd/get/xml/${chave}`, { method: "GET" }, "chave");
}
