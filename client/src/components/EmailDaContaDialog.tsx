import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { trpc } from "@/lib/trpc";
import { FormEvent, useEffect, useState } from "react";
import { toast } from "sonner";

export type ContaComEmail = { id: number; name: string | null; email: string | null };

/**
 * Corrige o e-mail de uma conta pelo administrador.
 *
 * O e-mail é o login, então um endereço digitado errado deixa a conta sem
 * entrada e sem o link de senha. Quem administra corrige aqui, sem precisar
 * que o fornecedor refaça o cadastro.
 */
export default function EmailDaContaDialog({ conta, onFechar }: { conta: ContaComEmail | null; onFechar: () => void }) {
  const utils = trpc.useUtils();
  const [email, setEmail] = useState("");

  useEffect(() => {
    setEmail(conta?.email ?? "");
  }, [conta]);

  const alterar = trpc.staff.alterarEmail.useMutation({
    onSuccess: () => {
      toast.success("E-mail corrigido. A conta entra com o novo endereço.");
      void utils.staff.list.invalidate();
      void utils.staff.fornecedores.invalidate();
      onFechar();
    },
    onError: erro => toast.error(erro.message),
  });

  function salvar(evento: FormEvent) {
    evento.preventDefault();
    if (!conta) return;
    alterar.mutate({ userId: conta.id, email: email.trim() });
  }

  return (
    <Dialog open={Boolean(conta)} onOpenChange={aberto => !aberto && onFechar()}>
      <DialogContent className="w-[calc(100%-1rem)] rounded-[1.5rem] !border !border-line !bg-surface p-6 sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display text-xl font-extrabold text-ink">Corrigir e-mail</DialogTitle>
          <DialogDescription className="text-sm leading-6 text-ink-soft">
            {conta?.name ? `Conta de ${conta.name}. ` : ""}O novo e-mail passa a ser o login. O link de senha vai para ele.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={salvar} className="mt-4 space-y-4">
          <div>
            <Label htmlFor="corrigir-email" className="text-xs font-bold uppercase tracking-wide text-rvd-plum">Novo e-mail</Label>
            <Input id="corrigir-email" type="email" value={email} onChange={evento => setEmail(evento.target.value)} maxLength={320} required className="mt-2 h-11 border-line bg-surface text-rvd-plum" />
          </div>
          <div className="flex gap-3">
            <Button type="button" variant="ghost" onClick={onFechar} className="flex-1 border border-line bg-surface font-bold text-rvd-plum hover:bg-rvd-plum-pale">Cancelar</Button>
            <Button type="submit" disabled={alterar.isPending || !email.trim()} className="flex-1 bg-brand font-bold text-white hover:bg-brand/90">{alterar.isPending ? "Salvando..." : "Salvar e-mail"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
