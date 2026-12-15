import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "../drizzle/schema";

// A busca pela chave procura primeiro no próprio RVDlog+: achou o XML aqui, o
// PDF sai da conversão, que o Meu Danfe não cobra. A busca paga na Receita
// não pode ser chamada nesse caminho.

const mocks = vi.hoisted(() => ({
  xmlGuardadoPelaChaveDeAcesso: vi.fn(),
  registrarAvisoDoSistema: vi.fn(),
  storageLerTexto: vi.fn(),
}));

vi.mock("./db", async importOriginal => {
  const actual = await importOriginal<typeof import("./db")>();
  return { ...actual, xmlGuardadoPelaChaveDeAcesso: mocks.xmlGuardadoPelaChaveDeAcesso, registrarAvisoDoSistema: mocks.registrarAvisoDoSistema };
});
vi.mock("./storage", async importOriginal => {
  const actual = await importOriginal<typeof import("./storage")>();
  return { ...actual, storageLerTexto: mocks.storageLerTexto };
});

const { appRouter } = await import("./routers");
const { esquecerChamadasRecentes } = await import("./meuDanfe");

const CHAVE = "35261104689134000201550010000182921203700237";
const XML = `<?xml version="1.0"?><nfeProc><NFe><infNFe Id="NFe${CHAVE}"><ide><nNF>18292</nNF></ide></infNFe></NFe></nfeProc>`;

function admin(): User {
  const agora = new Date();
  return { id: 1, openId: "t-admin", name: "Admin", email: "admin@x.com", loginMethod: "test", passwordHash: null, role: "admin", companyCnpj: null, empresasOperadas: null, accessStatus: "approved", createdAt: agora, updatedAt: agora, lastSignedIn: agora } as unknown as User;
}
const como = (user: User) => appRouter.createCaller({ user, req: { protocol: "https", headers: {} }, res: { clearCookie: vi.fn(), cookie: vi.fn() } } as never);

describe("Meu Danfe: busca grátis no RVDlog+", () => {
  const fetchFalso = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.MEUDANFE_API_KEY = "chave-de-teste";
    esquecerChamadasRecentes();
    fetchFalso.mockReset();
    vi.stubGlobal("fetch", fetchFalso);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.MEUDANFE_API_KEY;
  });

  it("achou o XML no portal: gera o PDF pela conversão e não usa a busca paga", async () => {
    mocks.xmlGuardadoPelaChaveDeAcesso.mockResolvedValue({ id: 7, invoiceNumber: "18292", xmlStorageKey: "xml/7.xml" });
    mocks.storageLerTexto.mockResolvedValue(XML);
    fetchFalso.mockResolvedValue(new Response(JSON.stringify({ name: "NFE.pdf", type: "NFE", format: "BASE64", data: "JVBERi0=" }), { status: 200 }));
    const resposta = await como(admin()).meuDanfe.procurarNoPortal({ chave: CHAVE });
    expect(resposta).toMatchObject({ achou: true, invoiceNumber: "18292", xml: XML, pdf: { data: "JVBERi0=" } });
    expect(fetchFalso).toHaveBeenCalledTimes(1);
    expect(fetchFalso.mock.calls[0][0]).toBe("https://api.meudanfe.com.br/v2/fd/convert/xml-to-da");
  });

  it("não achou no portal: avisa e não chama o Meu Danfe", async () => {
    mocks.xmlGuardadoPelaChaveDeAcesso.mockResolvedValue(null);
    const resposta = await como(admin()).meuDanfe.procurarNoPortal({ chave: CHAVE });
    expect(resposta).toEqual({ achou: false });
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it("arquivo guardado que não é o XML desta chave conta como não achado", async () => {
    mocks.xmlGuardadoPelaChaveDeAcesso.mockResolvedValue({ id: 8, invoiceNumber: null, xmlStorageKey: "servico/8.pdf" });
    mocks.storageLerTexto.mockResolvedValue("%PDF-1.4 documento de serviço");
    const resposta = await como(admin()).meuDanfe.procurarNoPortal({ chave: CHAVE });
    expect(resposta).toEqual({ achou: false });
    expect(fetchFalso).not.toHaveBeenCalled();
  });
});
