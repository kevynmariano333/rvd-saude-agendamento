import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// O Dashboard monta os números a partir de listAppointments. Um campo que a
// consulta não traz chega como undefined, e o painel não reclama: só mostra
// zero. Foi assim que o cartão de recebidas sem agendamento nasceu vazio.
describe("a lista que alimenta o Dashboard", () => {
  const fonte = readFileSync(new URL("./db.ts", import.meta.url), "utf8");
  const inicio = fonte.indexOf("export async function listAppointments(");
  const consulta = fonte.slice(inicio, fonte.indexOf(".from(appointments)", inicio));

  it.each(["semAgendamento", "rejectionReasonCode", "recipientCnpj", "invoiceVolumeCount", "invoiceSupplierCnpj", "receivedAt", "scheduledFor", "updatedAt"])("traz %s", campo => {
    expect(consulta).toContain(`${campo}: appointments.${campo}`);
  });
});
