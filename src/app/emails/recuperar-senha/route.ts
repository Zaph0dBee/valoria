// Modelo do e-mail "esqueci minha senha", buscado pelo servidor de login (GoTrue) da VPS:
// GOTRUE_MAILER_TEMPLATES_RECOVERY aponta para cá. {{ .ConfirmationURL }} é preenchido por ele.
const html = `<!DOCTYPE html>
<html lang="pt-BR">
<body style="margin:0;padding:24px;background:#f6f3ee;font-family:Arial,Helvetica,sans-serif;color:#0A2E20">
  <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:8px;padding:32px">
    <p style="font-size:20px;font-weight:bold;margin:0 0 24px">Valoria</p>
    <p style="margin:0 0 16px">Recebemos um pedido para criar uma senha nova para a sua conta ({{ .Email }}).</p>
    <p style="margin:0 0 24px">
      <a href="{{ .ConfirmationURL }}" style="display:inline-block;background:#0A2E20;color:#f3ebdd;padding:12px 20px;border-radius:6px;text-decoration:none">Criar senha nova</a>
    </p>
    <p style="margin:0 0 8px;font-size:13px;color:#555">Abra o link no mesmo navegador em que pediu. Ele vale por 1 hora e só pode ser usado uma vez.</p>
    <p style="margin:0;font-size:13px;color:#555">Se não foi você, ignore este e-mail: sua senha continua a mesma.</p>
  </div>
</body>
</html>`;

export function GET() {
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
}
