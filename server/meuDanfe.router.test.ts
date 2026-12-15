import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "../drizzle/schema";

// O DANFE da nota sai do XML que ela já trouxe para o RVDlog+, pela conversão
// do Meu Danfe, que é grátis. Nada é buscado na Receita.

const mocks = vi.hoisted(() => ({
  getAppointmentById: vi.fn(),
  storageLerTexto: vi.fn(),
}));

vi.mock("./db", async importOriginal => {
  const actual = await importOriginal<typeof import("./db")>();
  return { ...actual, getAppointmentById: mocks.getAppointmentById };
});
vi.mock("./storage", async importOriginal => {
  const actual = await importOriginal<typeof import("./storage")>();
  return { ...actual, storageLerTexto: mocks.storageLerTexto };
});

const { appRouter } = await import("./routers");

const HOSPITAL = "06033403000113";
const XML = `<?xml version="1.0"?><nfeProc><NFe><infNFe Id="NFe35261104689134000201550010000182921203700237"><ide><nNF>18292</nNF></ide></infNFe></NFe></nfeProc>`;

function usuario(role: User["role"]): User {
  const agora = new Date();
  return { id: 1, openId: `t-${role}`, name: "Teste", email: `${role}@x.com`, loginMethod: "test", passwordHash: null, role, companyCnpj: null, empresasOperadas: null, accessStatus: "approved", createdAt: agora, updatedAt: agora, lastSignedIn: agora } as unknown as User;
}
const como = (user: User) => appRouter.createCaller({ user, req: { protocol: "https", headers: {} }, res: { clearCookie: vi.fn(), cookie: vi.fn() } } as never);

describe("DANFE da nota pelo Meu Danfe", () => {
  const fetchFalso = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.MEUDANFE_API_KEY = "chave-de-teste";
    fetchFalso.mockReset();
    vi.stubGlobal("fetch", fetchFalso);
    mocks.getAppointmentById.mockResolvedValue({ id: 7, supplierId: 50, status: "received", source: "manual_xml", invoiceNumber: "18292", recipientCnpj: HOSPITAL, xmlStorageKey: "xml/7.xml" });
    mocks.storageLerTexto.mockResolvedValue(XML);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.MEUDANFE_API_KEY;
  });

  it("gera o DANFE pela conversão, com o XML guardado da nota", async () => {
    fetchFalso.mockResolvedValue(new Response(JSON.stringify({ name: "NFE.pdf", type: "NFE", format: "BASE64", data: "JVBERi0=" }), { status: 200 }));
    const resposta = await como(usuario("operator")).meuDanfe.danfeDaNota({ appointmentId: 7 });
    expect(resposta).toMatchObject({ numero: "18292", pdf: { data: "JVBERi0=" } });
    expect(fetchFalso).toHaveBeenCalledTimes(1);
    expect(fetchFalso.mock.calls[0][0]).toBe("https://api.meudanfe.com.br/v2/fd/convert/xml-to-da");
    expect(fetchFalso.mock.calls[0][1].body).toBe(XML);
  });

  it("nota de serviço não tem DANFE", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 8, supplierId: 50, status: "received", source: "servico", invoiceNumber: "1", recipientCnpj: HOSPITAL, xmlStorageKey: "servico/8.pdf" });
    await expect(como(usuario("admin")).meuDanfe.danfeDaNota({ appointmentId: 8 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it("nota sem XML guardado avisa e não chama o Meu Danfe", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 9, supplierId: 50, status: "received", source: "portal", invoiceNumber: "2", recipientCnpj: HOSPITAL, xmlStorageKey: null });
    await expect(como(usuario("admin")).meuDanfe.danfeDaNota({ appointmentId: 9 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it("o fornecedor baixa o DANFE da própria nota", async () => {
    fetchFalso.mockResolvedValue(new Response(JSON.stringify({ name: "NFE.pdf", type: "NFE", format: "BASE64", data: "JVBERi0=" }), { status: 200 }));
    const dono = { ...usuario("supplier"), id: 50 } as User;
    await expect(como(dono).meuDanfe.danfeDaNota({ appointmentId: 7 })).resolves.toMatchObject({ pdf: { data: "JVBERi0=" } });
  });

  it("quem não enxerga a nota não baixa o DANFE dela", async () => {
    const outroFornecedor = { ...usuario("supplier"), id: 99 } as User;
    await expect(como(outroFornecedor).meuDanfe.danfeDaNota({ appointmentId: 7 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(como(usuario("portaria")).meuDanfe.danfeDaNota({ appointmentId: 7 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(fetchFalso).not.toHaveBeenCalled();
  });
});
