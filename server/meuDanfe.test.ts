import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { baixarPdfDaNota, buscarNotaPelaChave, chaveDeAcessoLimpa, converterXmlEmPdf, ErroDoMeuDanfe, esquecerChamadasRecentes, meuDanfeConfigurado } from "./meuDanfe";

const CHAVE = "35261104689134000201550010000182921203700237";

function respostaJson(status: number, corpo: unknown) {
  return new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });
}

describe("Meu Danfe", () => {
  const fetchFalso = vi.fn();
  beforeEach(() => {
    process.env.MEUDANFE_API_KEY = "chave-de-teste";
    esquecerChamadasRecentes();
    fetchFalso.mockReset();
    vi.stubGlobal("fetch", fetchFalso);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.MEUDANFE_API_KEY;
  });

  it("limpa a chave de acesso: espaços, pontos e o prefixo NFe saem", () => {
    expect(chaveDeAcessoLimpa(` NFe${CHAVE.slice(0, 20)} ${CHAVE.slice(20)} `)).toBe(CHAVE);
    expect(chaveDeAcessoLimpa("123")).toBeNull();
  });

  it("converte o XML mandando o texto puro e a Api-Key no cabeçalho", async () => {
    fetchFalso.mockResolvedValue(respostaJson(200, { name: "NFE-1.pdf", type: "NFE", format: "BASE64", data: "JVBERi0=" }));
    const arquivo = await converterXmlEmPdf("<nfeProc/>", "simplified");
    expect(arquivo.data).toBe("JVBERi0=");
    const [url, init] = fetchFalso.mock.calls[0];
    expect(url).toBe("https://api.meudanfe.com.br/v2/fd/convert/xml-to-simplified");
    expect(init.method).toBe("POST");
    expect(init.body).toBe("<nfeProc/>");
    expect(init.headers["Api-Key"]).toBe("chave-de-teste");
  });

  it("busca a nota pela chave com PUT", async () => {
    fetchFalso.mockResolvedValue(respostaJson(200, { value: CHAVE, type: "NFE", status: "OK", statusMessage: "Ok" }));
    const busca = await buscarNotaPelaChave(CHAVE);
    expect(busca.status).toBe("OK");
    expect(fetchFalso.mock.calls[0][0]).toBe(`https://api.meudanfe.com.br/v2/fd/add/${CHAVE}`);
    expect(fetchFalso.mock.calls[0][1].method).toBe("PUT");
  });

  it("traduz os erros da API em mensagens para a tela", async () => {
    fetchFalso.mockResolvedValue(respostaJson(402, {}));
    await expect(buscarNotaPelaChave(CHAVE)).rejects.toThrow(/Saldo insuficiente/);
    esquecerChamadasRecentes();
    fetchFalso.mockResolvedValue(respostaJson(404, {}));
    await expect(baixarPdfDaNota(CHAVE)).rejects.toThrow(/ainda não está na conta/);
  });

  it("sem a variável MEUDANFE_API_KEY não chama a API", async () => {
    delete process.env.MEUDANFE_API_KEY;
    expect(meuDanfeConfigurado()).toBe(false);
    await expect(converterXmlEmPdf("<nfeProc/>")).rejects.toBeInstanceOf(ErroDoMeuDanfe);
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it("espera entre duas chamadas da mesma chave, para a conta não ser bloqueada", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
    try {
      fetchFalso.mockImplementation(async () => respostaJson(200, { value: CHAVE, type: "NFE", status: "WAITING", statusMessage: "Na fila" }));
      await buscarNotaPelaChave(CHAVE);
      const segunda = buscarNotaPelaChave(CHAVE);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(fetchFalso).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(600);
      await segunda;
      expect(fetchFalso).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
