# Hub IA

Um hub simples e limpo dos seus projetos de IA, inspirado na **Google Play Store**.

- **Site ao vivo (GitHub Pages)**: https://davissribeiro.github.io/hub-ia/
- **Download direto do APK**: https://github.com/davissribeiro/hub-ia/releases/latest/download/Hub-IA.apk (também disponível no botão **Baixar APK** direto no site!)
- **Web App (`www/`)**: grade de aplicativos com ícone e nome, busca, filtros por categoria, tema claro/escuro e página completa de detalhes para cada app.
- **APK Android WebView (`android/`)**: abre o Hub IA direto como aplicativo instalado no celular (sem precisar do navegador), com suporte nativo a download de APKs via `DownloadManager`, links externos, compartilhamento e botão voltar.
- **Sincronização automática**: lê o arquivo `www/apps.json` direto do GitHub quando há internet (assim você adiciona apps novos **sem precisar reinstalar o APK**) e consulta automaticamente a **última release** e o **link direto do `.apk`** de qualquer app que tenha `githubRepo` configurado.

---

## Estrutura do projeto

```text
hub-ia/
├── PROJETOS.md                # Tabela fácil para cadastrar/editar seus projetos direto no GitHub
├── www/                       # Interface web (fonte única da verdade)
│   ├── index.html
│   ├── styles.css
│   ├── app.js
│   ├── apps.json              # Catálogo dos seus apps
│   ├── manifest.json
│   └── assets/icons/          # Ícones dos apps
├── android/                   # Projeto Android WebView (leve, sem dependências extras)
└── .github/workflows/         # Automação para gerar APK e publicar no GitHub Pages
```

---

## Como adicionar ou editar um aplicativo

O jeito mais fácil é preencher a planilha oficial **[Hub IA — Projetos (Google Sheets)](https://docs.google.com/spreadsheets/d/17d_Z2pk4yKwn7oPvB3rnuJsIpK4_EJOGzG3F_F_aiDA/edit)** (ou a tabela em **[`PROJETOS.md`](PROJETOS.md)** direto no GitHub) e depois pedir no chat do Antigravity: *"Atualize o Hub IA pela planilha"*.

Você também pode editar `www/apps.json` manualmente no GitHub ou simplesmente **pedir no chat do Antigravity** (por exemplo: *"Adicione meu app X com o repositório davissribeiro/meu-app e o site https://..."*).

Exemplo de entrada em `www/apps.json`:

```json
{
  "id": "meu-app-ia",
  "name": "Meu App IA",
  "shortTag": "Assistente diário",
  "category": "Produtividade",
  "icon": "assets/icons/meu-app.png",
  "accentColor": "#01875F",
  "developer": "davissribeiro",
  "version": "1.0.0",
  "size": "10,0 MB",
  "platforms": ["Android", "Web"],
  "updatedAt": "2026-12-27",
  "githubRepo": "davissribeiro/meu-app-ia",
  "apkUrl": "",
  "releasesUrl": "",
  "websiteUrl": "https://davissribeiro.github.io/meu-app-ia/",
  "summary": "Descrição curta do aplicativo.",
  "description": "Explicação mais completa exibida na página do app.",
  "features": [
    "Funcionalidade 1",
    "Funcionalidade 2"
  ],
  "changelog": [
    "Primeira versão"
  ],
  "highlights": [
    { "title": "Rápido", "subtitle": "Acesso direto pelo celular" }
  ]
}
```

### Como funciona a sincronização automática com o GitHub
Quando um app tem `"githubRepo": "usuario/repositorio"`:
1. O Hub IA consulta `https://api.github.com/repos/usuario/repositorio/releases/latest`.
2. Atualiza automaticamente a **versão**, **data**, **notas da versão (Novidades)** e o **link da página de Releases**.
3. Se existir um arquivo `.apk` anexado na release, o botão **Baixar APK** usa esse link direto e mostra o tamanho real do arquivo.
4. Se o app estiver offline ou sem release, ele usa os dados de reserva preenchidos no próprio `www/apps.json`.

---

## Como baixar o APK do Hub IA

1. Acesse a aba **Releases** do repositório no GitHub para baixar a versão mais recente (`Hub-IA.apk`).
2. Ou acesse **Actions → Build Hub IA APK** para baixar o artifact `Hub-IA-APK` gerado automaticamente a cada atualização.

Para gerar uma nova Release com APK anexado automaticamente:
```bash
git tag v1.0.1
git push origin v1.0.1
```

## Compilando o APK localmente

Com JDK 21 e Android SDK instalados:
```bash
cd android
gradle assembleDebug
```
O APK gerado ficará em `android/app/build/outputs/apk/debug/app-debug.apk`.
