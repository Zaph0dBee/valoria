'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ValoriaLogo } from '@/components/brand/logo';
import { createClient } from '@/lib/supabase/client';

// Chega aqui logado: o link do e-mail passa por /auth/callback, que abre a sessão.
export default function NovaSenhaPage() {
  const router = useRouter();
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState('');

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const password = (form.elements.namedItem('password') as HTMLInputElement).value;
    const confirm = (form.elements.namedItem('confirm') as HTMLInputElement).value;
    if (password !== confirm) {
      setError('As duas senhas não são iguais.');
      return;
    }
    setSaving(true);
    setError('');
    const { error: updateError } = await createClient().auth.updateUser({ password });
    if (updateError) {
      setError(updateError.code === 'same_password' ? 'Use uma senha diferente da anterior.' : updateError.message);
      setSaving(false);
      return;
    }
    router.push('/dashboard');
    router.refresh();
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <Link href="/" className="inline-block mb-10">
          <ValoriaLogo className="h-7 text-primary" />
        </Link>
        <h1 className="font-display text-4xl mb-2">Nova senha</h1>
        <p className="text-sm text-muted-foreground mb-8">Escolha a senha que vai usar daqui para a frente.</p>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="password">Nova senha (mínimo 8 caracteres)</Label>
            <Input id="password" name="password" type="password" autoComplete="new-password" minLength={8} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirm">Repita a nova senha</Label>
            <Input id="confirm" name="confirm" type="password" autoComplete="new-password" minLength={8} required />
          </div>
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          <Button type="submit" className="w-full" disabled={saving}>
            {saving ? 'Salvando…' : 'Salvar senha'}
          </Button>
        </form>
      </div>
    </div>
  );
}
