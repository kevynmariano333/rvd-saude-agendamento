import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { converterXmlEmPdf, ErroDoMeuDanfe } from "./meuDanfe";

function respostaJson(status: number, corpo: unknown) {
  return new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });
}

describe("Meu Danfe: conversão de XML em PDF", () => {
  const fetchFalso = vi.fn();
  beforeEach(() => {
    process.env.MEUDANFE_API_KEY = "chave-de-teste";
    fetchFalso.mockReset();
    vi.stubGlobal("fetch", fetchFalso);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.MEUDANFE_API_KEY;
  });

  it("manda o XML em texto puro e a Api-Key no cabeçalho", async () => {
    fetchFalso.mockResolvedValue(respostaJson(200, { name: "NFE-1.pdf", type: "NFE", format: "BASE64", data: "JVBERi0=" }));
    const arquivo = await converterXmlEmPdf("<nfeProc/>", "simplified");
    expect(arquivo.data).toBe("JVBERi0=");
    const [url, init] = fetchFalso.mock.calls[0];
    expect(url).toBe("https://api.meudanfe.com.br/v2/fd/convert/xml-to-simplified");
    expect(init.method).toBe("POST");
    expect(init.body).toBe("<nfeProc/>");
    expect(init.headers["Api-Key"]).toBe("chave-de-teste");
  });

  it("traduz o erro da API numa mensagem para a tela", async () => {
    fetchFalso.mockResolvedValue(respostaJson(401, {}));
    await expect(converterXmlEmPdf("<nfeProc/>")).rejects.toThrow(/MEUDANFE_API_KEY/);
  });

  it("sem a variável MEUDANFE_API_KEY não chama a API", async () => {
    delete process.env.MEUDANFE_API_KEY;
    await expect(converterXmlEmPdf("<nfeProc/>")).rejects.toBeInstanceOf(ErroDoMeuDanfe);
    expect(fetchFalso).not.toHaveBeenCalled();
  });
});
