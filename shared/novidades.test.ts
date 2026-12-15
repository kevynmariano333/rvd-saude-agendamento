import { describe, expect, it } from "vitest";
import { NOVIDADES, novidadesNaoVistas, ultimaNovidade, type Novidade } from "./novidades";

const lista: Novidade[] = [
  { id: "a", data: "2026-10-01", titulo: "A", texto: "a", perfis: ["supplier"] },
  { id: "b", data: "2026-12-01", titulo: "B", texto: "b", perfis: ["supplier", "operator"] },
  { id: "c", data: "2026-12-10", titulo: "C", texto: "c", perfis: ["operator"] },
];
const hoje = new Date("2026-12-15T12:00:00Z");

describe("novidades", () => {
  it("cada perfil vê só as dele", () => {
    expect(novidadesNaoVistas("supplier", null, hoje, lista).map(n => n.id)).toEqual(["b"]);
    expect(novidadesNaoVistas("operator", null, hoje, lista).map(n => n.id)).toEqual(["b", "c"]);
    expect(novidadesNaoVistas("portaria", null, hoje, lista)).toEqual([]);
  });

  it("quem nunca viu nenhuma vê só as dos últimos 30 dias", () => {
    expect(novidadesNaoVistas("supplier", null, hoje, lista).map(n => n.id)).not.toContain("a");
  });

  it("depois de ver, só aparece o que veio depois", () => {
    expect(novidadesNaoVistas("operator", "b", hoje, lista).map(n => n.id)).toEqual(["c"]);
    expect(novidadesNaoVistas("operator", "c", hoje, lista)).toEqual([]);
  });

  it("os ids da lista do portal são únicos e as datas estão em ordem", () => {
    const ids = NOVIDADES.map(n => n.id);
    expect(new Set(ids).size).toBe(ids.length);
    const datas = NOVIDADES.map(n => n.data);
    expect([...datas].sort()).toEqual(datas);
    expect(ultimaNovidade()).toBe(ids[ids.length - 1]);
  });

  it("mensagem com data de saída some depois do prazo, para quem ainda não viu", () => {
    const comPrazo: Novidade[] = [{ id: "natal", data: "2026-12-15", titulo: "Natal", texto: "t", perfis: ["supplier"], tipo: "mensagem", ate: "2027-01-03" }];
    expect(novidadesNaoVistas("supplier", null, new Date("2027-01-03T12:00:00Z"), comPrazo).map(n => n.id)).toEqual(["natal"]);
    expect(novidadesNaoVistas("supplier", null, new Date("2027-01-04T12:00:00Z"), comPrazo)).toEqual([]);
  });

  it("cada equipe recebe a sua mensagem de boas-festas, e só uma", () => {
    const natal = new Date("2026-12-20T12:00:00Z");
    for (const perfil of ["supplier", "planejador", "operator", "admin", "portaria"]) {
      expect(novidadesNaoVistas(perfil, null, natal).filter(n => n.tipo === "mensagem")).toHaveLength(1);
    }
    expect(novidadesNaoVistas("operacao", null, natal).filter(n => n.tipo === "mensagem")).toHaveLength(0);
  });

  it("quem já fechou a janela antes recebe a mensagem nova que entrou depois", () => {
    const natal = new Date("2026-12-20T12:00:00Z");
    const ids = novidadesNaoVistas("operator", "2026-12-boas-festas-planejadores", natal).filter(n => n.tipo === "mensagem").map(n => n.id);
    expect(ids).toEqual(["2026-12-boas-festas-operadores"]);
  });

  it("o administrador recebe a mesma mensagem dos operadores", () => {
    const natal = new Date("2026-12-20T12:00:00Z");
    expect(novidadesNaoVistas("admin", null, natal).filter(n => n.tipo === "mensagem").map(n => n.id)).toEqual(["2026-12-boas-festas-operadores"]);
  });
});

describe("aviso do Dashboard novo", () => {
  it("aparece para a mesa e não para fornecedor nem portaria", () => {
    const dia = new Date("2026-12-16T12:00:00Z");
    for (const perfil of ["admin", "operator", "planejador", "planejador_leitura"]) {
      expect(novidadesNaoVistas(perfil, "2026-12-boas-festas-portaria", dia).map(n => n.id)).toEqual(["2026-12-15-dashboard-indice"]);
    }
    for (const perfil of ["supplier", "portaria"]) {
      expect(novidadesNaoVistas(perfil, "2026-12-boas-festas-portaria", dia)).toEqual([]);
    }
  });
});
