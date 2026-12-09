// Os e-mails extras que recebem os avisos do fornecedor.
//
// O aviso de agendamento ia só para o e-mail de login, e o login costuma ser
// de uma pessoa só. O comercial e a logística do fornecedor ficavam sabendo da
// data por ela — quando ficavam. Aqui entram até três endereços a mais, sem
// mexer no login.

/** Quantos e-mails extras uma conta pode ter. */
export const MAX_EMAILS_DE_AVISO = 3;

const FORMATO_DE_EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

/** A lista guardada no banco (separada por vírgula), já limpa. */
export function lerEmailsDeAviso(gravado: string | null | undefined): string[] {
  return (gravado ?? "")
    .split(",")
    .map(email => email.trim().toLowerCase())
    .filter(Boolean);
}

/** Como a lista vai para o banco. Lista vazia vira nulo. */
export function gravarEmailsDeAviso(emails: readonly string[]): string | null {
  return emails.length ? emails.join(",") : null;
}

export type EmailsPreparados = { ok: true; emails: string[] } | { ok: false; erro: string };

/**
 * Confere a lista que a pessoa digitou.
 *
 * Linha vazia some, repetido conta uma vez, e o próprio e-mail de login sai
 * da lista: ele já recebe todos os avisos. E-mail mal escrito recusa a lista
 * inteira, dizendo qual — guardar só os bons calaria o erro de digitação.
 */
export function prepararEmailsDeAviso(lista: readonly string[], emailDeLogin: string | null | undefined): EmailsPreparados {
  const login = emailDeLogin?.trim().toLowerCase() ?? "";
  const emails: string[] = [];
  for (const digitado of lista) {
    const email = digitado.trim().toLowerCase();
    if (!email) continue;
    if (email.length > 320 || !FORMATO_DE_EMAIL.test(email)) {
      return { ok: false, erro: `"${digitado.trim()}" não é um e-mail válido.` };
    }
    if (email === login || emails.includes(email)) continue;
    emails.push(email);
  }
  if (emails.length > MAX_EMAILS_DE_AVISO) {
    return { ok: false, erro: `Cadastre no máximo ${MAX_EMAILS_DE_AVISO} e-mails de aviso, além do e-mail de login.` };
  }
  return { ok: true, emails };
}

/** Para quem vai o aviso: o e-mail de login e os extras, sem repetir. */
export function destinatariosDoAviso(conta: { email: string | null; emailsDeAviso?: string | null }): string[] {
  const todos = [conta.email?.trim().toLowerCase() ?? "", ...lerEmailsDeAviso(conta.emailsDeAviso)].filter(Boolean);
  return Array.from(new Set(todos));
}
