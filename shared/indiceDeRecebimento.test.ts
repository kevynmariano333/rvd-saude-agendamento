import { describe, expect, it } from "vitest";
import { diasDecorridos, indiceDoMes, nomeDoDiaDaSemana, variacaoPercentual } from "./indiceDeRecebimento";

// Dezembro de 2026 começa numa terça.
const dezembro = Array.from({ length: 31 }, (_, indice) => ({ day: indice + 1, total: 0 }));
function com(valores: Record<number, number>) {
  return dezembro.map(dia => ({ ...dia, total: valores[dia.day] ?? 0 }));
}

describe("diasDecorridos", () => {
  it("conta até hoje no mês em curso, o mês inteiro no passado e nada no futuro", () => {
    const hoje = new Date(2026, 11, 15, 10);
    expect(diasDecorridos(2026, 12, hoje)).toBe(15);
    expect(diasDecorridos(2026, 11, hoje)).toBe(30);
    expect(diasDecorridos(2027, 1, hoje)).toBe(0);
  });
});

describe("indiceDoMes", () => {
  const hoje = new Date(2026, 11, 15, 10);

  it("tira a média pelos dias úteis decorridos e acha o melhor e o pior dia", () => {
    // 1 a 15 de dezembro: 11 dias úteis (1-4, 7-11, 14-15).
    const indice = indiceDoMes(com({ 1: 10, 2: 20, 4: 5, 14: 30, 15: 10, 20: 99 }), 2026, 12, hoje);
    expect(indice.diasUteis).toBe(11);
    expect(indice.diasUteisComRecebimento).toBe(5);
    expect(indice.mediaPorDiaUtil).toBeCloseTo(75 / 11);
    expect(indice.melhorDia).toEqual({ day: 14, total: 30 });
    expect(indice.diaMaisFraco).toEqual({ day: 4, total: 5 });
  });

  it("dá a média de cada dia da semana e deixa o domingo de fora quando ninguém recebeu", () => {
    // Segundas: 7 e 14. Terças: 1, 8 e 15.
    const indice = indiceDoMes(com({ 7: 10, 14: 20, 1: 3, 8: 3, 15: 3 }), 2026, 12, hoje);
    expect(indice.porDiaDaSemana.map(dia => dia.nome)).toEqual(["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"]);
    expect(indice.porDiaDaSemana[0]).toMatchObject({ nome: "Seg", media: 15, dias: 2 });
    expect(indice.porDiaDaSemana[1]).toMatchObject({ nome: "Ter", media: 3, dias: 3 });
    expect(indice.diaMaisForte).toEqual({ nome: "Seg", participacao: 30 / 39 });
  });

  it("mostra o domingo quando houve recebimento nele", () => {
    const indice = indiceDoMes(com({ 13: 4 }), 2026, 12, hoje);
    expect(indice.porDiaDaSemana.at(-1)).toMatchObject({ nome: "Dom", total: 4 });
  });

  it("fica zerado num mês sem recebimentos", () => {
    const indice = indiceDoMes(dezembro, 2026, 12, hoje);
    expect(indice.mediaPorDiaUtil).toBe(0);
    expect(indice.melhorDia).toBeNull();
    expect(indice.diaMaisFraco).toBeNull();
    expect(indice.diaMaisForte).toBeNull();
  });
});

describe("apoios", () => {
  it("dá o nome do dia da semana", () => {
    expect(nomeDoDiaDaSemana(2026, 12, 14)).toBe("seg");
  });

  it("calcula a variação e não inventa base quando o anterior é zero", () => {
    expect(variacaoPercentual(110, 100)).toBeCloseTo(10);
    expect(variacaoPercentual(5, 0)).toBeNull();
  });
});
