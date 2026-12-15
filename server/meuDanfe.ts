// A conversão de XML em PDF pela API v2 do Meu Danfe
// (https://meudanfe.com.br/documentacao).
//
// Duas coisas: a conversão de XML em PDF (grátis), que gera o DANFE da nota,
// e a busca da NF-e pela chave de acesso, que traz o XML para o recebimento
// sem agendamento sem ninguém precisar importar o arquivo.
//
// A chave da API fica só na variável MEUDANFE_API_KEY do Railway. Nada daqui
// escreve no SIAL nem no banco do portal.

export const BASE_DO_MEU_DANFE = "https://api.meudanfe.com.br/v2";

/** Os layouts de PDF que a API gera. "da" é o DANFE/DACTE completo. */
export const MODELOS_DE_PDF = ["da", "simplified", "label", "retail"] as const;
export type ModeloDePdf = (typeof MODELOS_DE_PDF)[number];

const TEMPO_LIMITE_MS = 45_000;
/** O tempo mínimo entre duas chamadas para a mesma chave: menos de 1 s bloqueia a conta. */
const INTERVALO_POR_CHAVE_MS = 1_500;
/** O formato que a API aceita: a partir do CNPJ alfanumérico, as posições 7 a 18 podem ter letras. */
const FORMATO_DA_CHAVE = /^[0-9]{6}[A-Z0-9]{12}[0-9]{26}$/;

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
 * Espera a vez de uma chave. A documentação avisa: a mesma chave pedida duas
 * vezes em menos de um segundo bloqueia a conta e o IP.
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

/**
 * A mensagem que a tela mostra. Na busca pela chave, problema de conta (chave
 * da API, saldo) não é assunto de quem está na doca: a tela diz só que a busca
 * está indisponível, e o motivo fica no registro do sistema para o
 * administrador.
 */
function mensagemDaBusca(status: number): string {
  if (status === 400) return "Chave de acesso inválida. Confira os 44 números.";
  if (status === 404) return "Nota não encontrada pela chave. Carregue o XML da nota.";
  return "A busca pela chave está indisponível no momento. Carregue o XML da nota.";
}

function mensagemDoErro(status: number): string {
  switch (status) {
    case 400:
      return "O Meu Danfe não aceitou o XML desta nota: está vazio, inválido ou é de um tipo que ele não converte.";
    case 401:
      return "O Meu Danfe não aceitou a chave da API. Confira a variável MEUDANFE_API_KEY no Railway.";
    case 403:
      return "A chave da API do Meu Danfe foi substituída. Gere uma nova na Área do Cliente e atualize a variável MEUDANFE_API_KEY.";
    case 500:
      return "O Meu Danfe não conseguiu gerar o DANFE deste XML. Tente de novo mais tarde.";
    default:
      return `O Meu Danfe respondeu com erro ${status}. Tente de novo mais tarde.`;
  }
}

async function chamar<T>(caminho: string, init: RequestInit, mensagem: (status: number) => string): Promise<T> {
  const chave = chaveDaApi();
  if (!chave) throw new ErroDoMeuDanfe(503, mensagem(503));
  let resposta: Response;
  try {
    resposta = await fetch(`${BASE_DO_MEU_DANFE}${caminho}`, {
      ...init,
      headers: { Accept: "application/json", ...(init.headers as Record<string, string> | undefined), "Api-Key": chave },
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
  } catch (erro) {
    console.error("[Meu Danfe] falha de conexão:", erro);
    throw new ErroDoMeuDanfe(502, mensagem(502));
  }
  if (!resposta.ok) throw new ErroDoMeuDanfe(resposta.status, mensagem(resposta.status));
  return (await resposta.json()) as T;
}

/** Converte o XML em PDF no layout pedido. Grátis. */
export async function converterXmlEmPdf(xml: string, modelo: ModeloDePdf = "da"): Promise<ArquivoDoMeuDanfe> {
  return chamar<ArquivoDoMeuDanfe>(
    `/fd/convert/xml-to-${modelo}`,
    { method: "POST", headers: { "Content-Type": "text/plain; charset=utf-8" }, body: xml },
    status =>
      status === 503
        ? "O DANFE ainda não está disponível: falta a variável MEUDANFE_API_KEY no Railway."
        : status === 502
          ? "Não foi possível falar com o Meu Danfe agora. Tente de novo em alguns minutos."
          : mensagemDoErro(status),
  );
}

/**
 * Pede a NF-e na Receita pela chave, e consulta o andamento quando chamada de
 * novo com a mesma chave: WAITING e SEARCHING ainda estão na fila.
 */
export async function buscarNotaPelaChave(chave: string): Promise<BuscaDoMeuDanfe> {
  await aguardarVezDaChave(chave);
  return chamar<BuscaDoMeuDanfe>(`/fd/add/${chave}`, { method: "PUT" }, mensagemDaBusca);
}

/** O XML de uma nota que a busca pela chave já trouxe. */
export async function baixarXmlDaNota(chave: string): Promise<ArquivoDoMeuDanfe> {
  await aguardarVezDaChave(chave);
  return chamar<ArquivoDoMeuDanfe>(`/fd/get/xml/${chave}`, { method: "GET" }, mensagemDaBusca);
}
