'use client';

import * as React from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ValoriaLogo } from '@/components/brand/logo';
import { createClient } from '@/lib/supabase/client';

export default function RecuperarSenhaPage() {
  const [status, setStatus] = React.useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [message, setMessage] = React.useState('');

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setStatus('sending');
    const email = (e.currentTarget.elements.namedItem('email') as HTMLInputElement).value;
    const { error } = await createClient().auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth/callback?next=/nova-senha`,
    });
    if (error) {
      setMessage(error.status === 429 ? 'Muitos pedidos seguidos. Espere alguns minutos e tente de novo.' : error.message);
      setStatus('error');
      return;
    }
    setStatus('sent');
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <Link href="/" className="inline-block mb-10">
          <ValoriaLogo className="h-7 text-primary" />
        </Link>
        <h1 className="font-display text-4xl mb-2">Esqueci minha senha</h1>
        {status === 'sent' ? (
          <p className="text-sm text-muted-foreground" role="status">
            Se esse e-mail tiver conta no Valoria, enviamos um link para criar uma senha nova.
            Abra o link <strong>neste mesmo navegador</strong>. Não chegou? Olhe o spam.
          </p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground mb-8">
              Informe o e-mail da sua conta e enviaremos um link para criar uma senha nova.
            </p>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email">E-mail</Label>
                <Input id="email" name="email" type="email" autoComplete="email" required />
              </div>
              {status === 'error' && <p className="text-sm text-destructive" role="alert">{message}</p>}
              <Button type="submit" className="w-full" disabled={status === 'sending'}>
                {status === 'sending' ? 'Enviando…' : 'Enviar link'}
              </Button>
            </form>
          </>
        )}
        <p className="mt-8 text-sm text-muted-foreground">
          <Link href="/login" className="text-primary font-medium underline-offset-4 hover:underline">
            Voltar para o login
          </Link>
        </p>
      </div>
    </div>
  );
}
