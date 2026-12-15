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

  it("a mensagem de boas-festas vai para fornecedores e planejadores, e não para a portaria", () => {
    const natal = new Date("2026-12-20T12:00:00Z");
    expect(novidadesNaoVistas("supplier", null, natal).some(n => n.tipo === "mensagem")).toBe(true);
    expect(novidadesNaoVistas("planejador", null, natal).some(n => n.tipo === "mensagem")).toBe(true);
    expect(novidadesNaoVistas("portaria", null, natal)).toEqual([]);
  });
});
