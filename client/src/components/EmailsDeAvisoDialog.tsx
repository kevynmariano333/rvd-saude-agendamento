import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { trpc } from "@/lib/trpc";
import { lerEmailsDeAviso, MAX_EMAILS_DE_AVISO } from "@shared/emailsDeAviso";
import { Mail, Plus, Trash2 } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import { toast } from "sonner";

/** A conta de fornecedor que o administrador está ajustando. */
export type ContaComAvisos = { id: number; name: string | null; email: string | null; emailsDeAviso?: string | null };

/**
 * Quem mais recebe os avisos de agendamento, remarcação e recusa.
 *
 * Sem `conta`, é o próprio fornecedor ajustando a conta dele. Com `conta`, é o
 * administrador ajustando a de um fornecedor. O e-mail de login sempre recebe
 * e não muda por aqui.
 */
export default function EmailsDeAvisoDialog({ open, onOpenChange, conta }: { open: boolean; onOpenChange: (aberto: boolean) => void; conta?: ContaComAvisos | null }) {
  const utils = trpc.useUtils();
  const doAdministrador = Boolean(conta);
  const proprios = trpc.auth.emailsDeAviso.useQuery(undefined, { enabled: open && !doAdministrador });
  const [emails, setEmails] = useState<string[]>([""]);

  const login = doAdministrador ? conta?.email ?? null : proprios.data?.login ?? null;

  useEffect(() => {
    if (!open) return;
    const atuais = doAdministrador ? lerEmailsDeAviso(conta?.emailsDeAviso) : proprios.data?.extras ?? [];
    setEmails(atuais.length ? atuais : [""]);
  }, [open, doAdministrador, conta, proprios.data]);

  const aoSalvar = (extras: string[]) => {
    toast.success(extras.length ? `Os avisos vão também para ${extras.length} e-mail(s) extra(s).` : "Os avisos vão só para o e-mail de login.");
    void utils.auth.emailsDeAviso.invalidate();
    void utils.staff.fornecedores.invalidate();
    onOpenChange(false);
  };
  const salvarProprios = trpc.auth.salvarEmailsDeAviso.useMutation({ onSuccess: dados => aoSalvar(dados.extras), onError: erro => toast.error(erro.message) });
  const salvarDoFornecedor = trpc.staff.emailsDeAviso.useMutation({ onSuccess: dados => aoSalvar(dados.extras), onError: erro => toast.error(erro.message) });
  const salvando = salvarProprios.isPending || salvarDoFornecedor.isPending;

  function salvar(evento: FormEvent) {
    evento.preventDefault();
    const lista = emails.map(email => email.trim()).filter(Boolean);
    if (conta) salvarDoFornecedor.mutate({ userId: conta.id, emails: lista });
    else salvarProprios.mutate({ emails: lista });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100%-1rem)] rounded-[1.5rem] !border !border-line !bg-surface p-6 sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-display text-xl font-extrabold text-ink"><Mail className="size-5 text-rvd-plum" />E-mails de aviso</DialogTitle>
          <DialogDescription className="text-sm leading-6 text-ink-soft">
            {doAdministrador && conta?.name ? `Conta de ${conta.name}. ` : ""}
            Os avisos de agendamento, remarcação e recusa vão para o e-mail de login e para os e-mails abaixo. O login não muda.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={salvar} className="mt-2 space-y-4">
          <div className="rounded-xl border border-line bg-canvas px-3 py-2.5 text-sm">
            <p className="text-[11px] font-bold uppercase tracking-wide text-ink-faint">Sempre recebe (login)</p>
            <p className="mt-0.5 font-semibold text-ink">{login ?? "—"}</p>
          </div>
          <div className="space-y-2">
            <Label className="text-xs font-bold uppercase tracking-wide text-rvd-plum">E-mails extras (até {MAX_EMAILS_DE_AVISO})</Label>
            {emails.map((email, indice) => (
              <div key={indice} className="flex gap-2">
                <Input
                  type="email"
                  value={email}
                  onChange={evento => setEmails(atual => atual.map((item, i) => (i === indice ? evento.target.value : item)))}
                  maxLength={320}
                  placeholder="email@empresa.com"
                  aria-label={`E-mail extra ${indice + 1}`}
                  className="h-11 border-line bg-surface text-rvd-plum"
                />
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setEmails(atual => (atual.length > 1 ? atual.filter((_, i) => i !== indice) : [""]))}
                  title="Tirar este e-mail"
                  className="h-11 shrink-0 border border-line px-3 text-ink-soft hover:text-state-stop"
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            ))}
            {emails.length < MAX_EMAILS_DE_AVISO && (
              <button type="button" onClick={() => setEmails(atual => [...atual, ""])} className="inline-flex items-center gap-1.5 text-xs font-bold text-rvd-plum hover:underline">
                <Plus className="size-3.5" />Outro e-mail
              </button>
            )}
          </div>
          <div className="flex gap-3 pt-1">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} className="flex-1 border border-line bg-surface font-bold text-rvd-plum hover:bg-rvd-plum-pale">Cancelar</Button>
            <Button type="submit" disabled={salvando} className="flex-1 bg-brand font-bold text-white hover:bg-brand/90">{salvando ? "Salvando..." : "Salvar"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
