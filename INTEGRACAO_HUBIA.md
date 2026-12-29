# Guia de Integração de Projetos no HubIA

> **Para agentes de IA:** Se o usuário pediu *"faça os ajustes necessários para este projeto funcionar dentro do HubIA"*, siga este checklist de ponta a ponta **de acordo com o tipo de projeto** (Android APK, Web, Dual Android+Web, ou Plugin/CLI/Estudo). Não pule a etapa de **assinatura fixa** em projetos Android.

**Repositório central:** `davissribeiro/hub-ia`
- **Catálogo (fonte ao vivo do app):** `https://raw.githubusercontent.com/davissribeiro/hub-ia/main/www/apps.json`
- **Ícones (fallback remoto automático):** `https://raw.githubusercontent.com/davissribeiro/hub-ia/main/www/assets/icons/<id>.png`
- **Site:** `https://davissribeiro.github.io/hub-ia/`
- **Planilha de apoio (Google Sheets):** `https://docs.google.com/spreadsheets/d/17d_Z2pk4yKwn7oPvB3rnuJsIpK4_EJOGzG3F_F_aiDA/edit`
- **Referência real de workflow/assinatura no próprio HubIA:** `.github/workflows/build-apk.yml` e `android/app/build.gradle`

---

## 1. Como o HubIA consome outros projetos (regras reais do código)

Antes de alterar qualquer coisa, entenda exatamente o que o HubIA (`www/app.js` + `MainActivity.java`) espera:

1. **Catálogo ao vivo:** o APK do HubIA baixa `www/apps.json` direto de `raw.githubusercontent.com` quando há internet — novos apps e metadados aparecem **sem precisar reinstalar o HubIA**.
2. **Sincronização automática de Releases (`githubRepo`):**
   - Quando um app tem `"githubRepo": "usuario/repositorio"`, o HubIA chama:
     ```
     https://api.github.com/repos/usuario/repositorio/releases/latest
     ```
     (cache de 30 minutos; **API pública sem autenticação/token**).
   - **Apenas repositórios públicos funcionam:** sem token, a GitHub API não sincroniza repositórios privados (retorna erro `404`/`403` e mantém os dados estáticos de `www/apps.json`). Além disso, a release **não pode** ser *draft* nem *prerelease* (o endpoint `/releases/latest` ignora ambos).
   - Quando encontra a release, o HubIA sobrescreve automaticamente:
     - `version` (tira prefixo inicial `app-` e/ou `v` da `tag_name`)
     - `updatedAt` (`published_at`)
     - `releasesUrl` (`html_url`)
     - `releaseNotesMarkdown` (`body` em Markdown — renderiza `#`, `-`/`*`/`•`, `` `código` `` e `**negrito**` em **Novidades**)
     - `apkUrl`, `apkName` e `size` usando o **primeiro asset que termina com `.apk`** (por isso cada Release deve ter **1 único `.apk` universal assinado**).
3. **Detecção de app instalado / atualização no Android:**
   - Usa `packageName` via `PackageManager.getPackageInfo(...)`.
   - Compara `PackageInfo.versionName` com a `version` do catálogo/release usando `parseVersionParts()`:
     - Remove prefixos `app-` e `v`.
     - Extrai **apenas o primeiro** trecho numérico `\d+(?:\.\d+)*` e compara segmento a segmento.
     - **Atenção:** sufixos como `-build7` são ignorados (ex.: `0.1-build7` e `0.1-build8` são ambos lidos como `0.1`, impedindo a detecção de atualização).
   - Se o app instalado for mais antigo **e** houver `apkUrl`, o HubIA mostra o selo e o botão **`Atualizar`**.
   - Se estiver atualizado, mostra **`Instalado`** e **`Abrir app`** (exceto para o próprio HubIA).
4. **Download de APK e links externos:**
   - No APK do HubIA, APKs são baixados pelo `DownloadManager` (`AndroidBridge.downloadApk`) e sites/repositórios abrem no navegador externo (`AndroidBridge.openExternal`).
   - Sempre use URLs **`https://`**.
5. **Projetos sem APK, sem site e sem Release (CLI / Plugin / Python):**
   - Deixe `"githubRepo": ""` (evita chamadas 404 na API do GitHub).
   - Preencha `"repoUrl"` com o link do repositório — o HubIA exibe o botão **`Abrir repositório`** (ele só aparece quando não há `apkUrl`, `websiteUrl` nem `releasesUrl`).
   - Use `"note"` para explicar brevemente como instalar/usar.

---

## 2. Checklist obrigatório para projetos **Android (APK)**

### 2.1. Assinatura fixa com keystore em GitHub Actions Secrets (CRÍTICO)

> **Nunca** publique no GitHub Releases um APK gerado apenas com `gradle assembleDebug` no runner efêmero do GitHub Actions. Cada build gera um `debug.keystore` diferente e o Android bloqueia atualizações por cima com o erro:
> *"O app não foi instalado porque o pacote tem um conflito com um pacote já existente."*

Faça exatamente isto:

1. **Verifique o `.gitignore`** — garanta que contém:
   ```gitignore
   *.apk
   *.aab
   *.jks
   *.keystore
   ```
2. **Confira se o repositório já tem os 4 secrets** (`gh secret list --repo <owner>/<repo>`):
   - `ANDROID_KEYSTORE_BASE64`
   - `ANDROID_KEYSTORE_PASSWORD`
   - `ANDROID_KEY_ALIAS`
   - `ANDROID_KEY_PASSWORD`
   - **Se não tiver** (e o usuário não fornecer um keystore existente), siga o padrão de **1 keystore dedicada por app** (isolada em pasta privada e registrada em cofre de senhas — isso facilita eventual publicação, transferência ou venda do app na Google Play no futuro). Gere-a **fora do repositório** (nunca commite o `.jks` em repo público!):
     ```bash
     keytool -genkeypair -v \
       -keystore /tmp/<app>-release.jks \
       -storetype PKCS12 \
       -keyalg RSA \
       -keysize 2048 \
       -validity 10000 \
       -alias <app> \
       -dname "CN=<AppName>, OU=Apps, O=Davi Ribeiro, L=Brazil, S=MG, C=BR" \
       -storepass "<SENHA_FORTE>" \
       -keypass "<SENHA_FORTE>"
     ```
     Salve os 4 valores via stdin no GitHub Actions Secrets (`gh secret set ...`).
   - **Backup obrigatório fora da VM remota (CRÍTICO):** a VM remota é **efêmera** (arquivos em `/tmp` ou no disco dela podem ser perdidos ao encerrar/resetar o ambiente).
     - **Padrão de backup privado no Google Drive:** sempre que o Google Drive estiver conectado, faça backup em:
       - Localize a pasta **`Projetos`** (a que contém os projetos do HubIA, como `Controle`, `Hub-ia`, `Orquestrador`, `Visor` — **nunca** use uma pasta `Projetos` antiga diferente).
       - Dentro dela, entre em **`Backup Keystore`** (crie se não existir).
       - Dentro de `Backup Keystore`, crie uma pasta **privada** (sem compartilhamento) chamada **`<Nome do Projeto> - Backup Keystore`** (ex.: `HubIA - Backup Keystore`).
       - Envie para essa pasta:
         1. `<app>-release.jks` (arquivo do keystore)
         2. `credentials.env` (`ALIAS`, `STORE_PASS`, `KEY_PASS`)
         3. `LEIA-ME.txt` (repositório, `applicationId`, SHA-256 do certificado, validade e mapeamento dos 4 secrets do GitHub Actions).
     - **Se o Google Drive não estiver conectado**, avise o usuário para conectar ou entregue o backup por outro meio seguro, e **não apague a cópia da VM antes que o usuário confirme que salvou o backup fora dela** (mantendo-o sempre fora do `git` e de repositórios públicos).
     - **Nunca** compartilhe publicamente a pasta nem commite o `.jks` ou senhas no GitHub.
     - Perder o `.jks` (ou a senha) obriga a desinstalar/reinstalar o app uma vez no futuro para trocar de assinatura e impede atualizar um app já publicado na Google Play.
   - **Se já tinha APK antigo publicado com assinatura aleatória de debug**, avise o usuário que na primeira troca será necessário **desinstalar uma única vez** no celular e instalar o novo APK assinado; depois disso todas as atualizações instalam por cima normalmente.
3. **Configure `signingConfigs.release` em `android/app/build.gradle`** (lendo variáveis de ambiente):
   ```groovy
   signingConfigs {
       release {
           def keystorePath = System.getenv("ANDROID_KEYSTORE_PATH")
           if (keystorePath && file(keystorePath).exists()) {
               storeFile file(keystorePath)
               storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
               keyAlias System.getenv("ANDROID_KEY_ALIAS")
               keyPassword System.getenv("ANDROID_KEY_PASSWORD")
               enableV1Signing true
               enableV2Signing true
           }
       }
   }

   buildTypes {
       release {
           def keystorePath = System.getenv("ANDROID_KEYSTORE_PATH")
           if (keystorePath && file(keystorePath).exists()) {
               signingConfig signingConfigs.release
           }
           minifyEnabled false // ou true se já tiver proguard-rules testadas
           shrinkResources false
           proguardFiles getDefaultProguardFile('proguard-android-optimize.txt'), 'proguard-rules.pro'
       }
   }
   ```
   > **Comportamento local vs. CI:** se `ANDROID_KEYSTORE_PATH` **não estiver definido** (ou o arquivo não existir), esse `if` faz o Gradle gerar um **APK *unsigned* localmente** (`app-release-unsigned.apk`), útil apenas para testar compilação sem expor a chave. **No CI (passo 4 abaixo), nunca dependa desse fallback:** o workflow deve **falhar imediatamente** (`exit 1`) se qualquer um dos 4 secrets `ANDROID_KEYSTORE_*` estiver ausente ou vazio.
4. **Workflow de build (`.github/workflows/build-apk.yml`)**:
   - **Falhar imediatamente** se qualquer um dos 4 secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`) estiver ausente ou vazio (evita publicar APK sem assinatura).
   - Decodificar `ANDROID_KEYSTORE_BASE64` para `${RUNNER_TEMP}/release.jks`.
   - Rodar `gradle assembleRelease --no-daemon` com as 4 variáveis de ambiente (`ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`).
   - Gerar **1 único arquivo `.apk` universal assinado** (não habilite *ABI splits* nem anexe APKs `debug` ou `unsigned` na mesma Release). Copie `app-release.apk` para um nome limpo e estável (ex.: `<NomeDoApp>.apk`).
   - Verificar a assinatura no log com `keytool -printcert -jarfile <NomeDoApp>.apk | grep -E "Owner:|SHA256:"` — e, para APKs apenas v2 (comum quando `minSdkVersion >= 24` e `enableV1Signing` não está ativo, onde `keytool` retorna `Not a signed jar file`), usar fallback automático para `apksigner verify --print-certs <NomeDoApp>.apk | grep -E "DN:|SHA-256 digest:"`.
   - Apagar `${RUNNER_TEMP}/release.jks` em um step com `if: always()`.
   - Anexar **somente** `<NomeDoApp>.apk` à GitHub Release ao dar push em tags `v*` (via `softprops/action-gh-release@v2`, `permissions: contents: write`, `generate_release_notes: true`).

### 2.2. Identificador e versionamento consistentes

- **`applicationId` / `packageName`**: único, em domínio reverso (ex.: `br.davi.meuapp` ou `io.github.davissribeiro.meuapp`) e **nunca alterado** depois de publicado.
- **`versionCode`**: inteiro estritamente crescente a cada release (`1 → 2 → 3 → ...`). Sem aumentar `versionCode`, o Android recusa a atualização.
- **`versionName` vs. tag da Release**: devem **bater exatamente** (ex.: `versionName "1.2.0"` ↔ tag `v1.2.0`).
  - Use **apenas semver limpa**: `vX.Y.Z` ou `vX.Y` (ex.: `v1.2.0`, `v0.3`).
  - **Não** coloque prefixos numéricos (ex.: `build2-v1.0.0`, pois o parser captura `2`) nem sufixos de build (ex.: `-build7`, pois `parseVersionParts()` em `www/app.js` compara apenas o primeiro trecho numérico `\d+(?:\.\d+)*`, ignorando `-build7` e falhando ao detectar atualizações entre builds como `v0.1-build7` → `v0.1-build8`).
- **Launcher Activity**: a Activity principal no `AndroidManifest.xml` precisa ter **`android:exported="true"`** (obrigatório no Android 12+ / API 31+) e o `intent-filter` com `ACTION_MAIN` + `CATEGORY_LAUNCHER` para que o HubIA consiga detectá-la (via `<queries>` genérico) e abrir o app pelo botão **`Abrir app`**. Opcionalmente, adicione `<package android:name="<applicationId>" />` em `android/app/src/main/AndroidManifest.xml` do `hub-ia` se necessário.

### 2.3. Release pública válida

- Criar tag `git tag -a vX.Y.Z -m "..."` (ou `vX.Y`) e `git push origin vX.Y.Z`.
- Confirmar no GitHub:
  - Release publicada (não *draft*, não *prerelease*) em repositório **público**.
  - **1 único arquivo `.apk` universal assinado** anexado como asset (`mergeWithRelease` seleciona o **primeiro** asset `.apk` encontrado).
  - Notas da versão claras em Markdown (com bullets `- ...`).
  - Certificado SHA-256 **idêntico** ao da release anterior (após migrar para assinatura fixa).

---

## 3. Checklist para projetos **Web** (ou **Android + Web**)

- URL pública em **`https://`** (GitHub Pages, Cloud Run, Cloudflare Pages etc.), sem tela de erro.
- Layout **responsivo para celular** (o HubIA é usado principalmente no Android).
- **Como preencher `githubRepo` em projetos só Web:**
  - **Com Releases públicas no GitHub** (ex.: `orquestrador`): preencha `"githubRepo": "owner/repo"` (apenas se o repositório for **público** e tiver release publicada não-*draft*/não-*prerelease*). O HubIA sincroniza automaticamente `version`, `updatedAt`, `releasesUrl` e `releaseNotesMarkdown`. Deixe `"apkUrl": ""` e `"packageName"` vazio/omitido.
  - **Sem Releases no GitHub ou em repositório privado** (ex.: `painel-dificult`): deixe `"githubRepo": ""` (evita chamadas `404`/`403` na API pública sem token), deixe `"apkUrl": ""` e `"releasesUrl": ""`, preencha `"websiteUrl"` com a URL `https://` e atualize `"version"` e `"updatedAt"` manualmente em `www/apps.json`.
- **Se for Android + Web**, preencha `websiteUrl` **e** `githubRepo` (repo público com release contendo 1 único `.apk` universal assinado): o HubIA exibe os botões corretos juntos (`Atualizar` / `Abrir app` / `Baixar APK` / `Abrir site` / `Releases`).

---

## 4. Checklist para **CLI / Plugin / Python / Projetos sem site ou APK**

- Deixe `"githubRepo": ""` (evita 404 na sincronização de releases).
- Preencha `"repoUrl": "https://github.com/usuario/repo"` (ativa o botão **`Abrir repositório`**).
- Deixe `"apkUrl": ""`, `"releasesUrl": ""`, `"websiteUrl": ""`.
- Preencha `"note"` com uma orientação curta de instalação/uso (ex.: como anexar o plugin ou rodar localmente).

---

## 5. Como cadastrar ou atualizar o projeto no `davissribeiro/hub-ia`

### 5.1. Ícone
- PNG **quadrado** (recomendado `512×512`), salvo em `www/assets/icons/<id>.png`.
- No JSON, referencie como `"assets/icons/<id>.png"`.

### 5.2. Entrada em `www/apps.json`

Use **todos** os campos relevantes neste padrão (mantenha `www/apps.json` válido com `python3 -m json.tool www/apps.json`):

```json
{
  "id": "slug-do-app",
  "name": "Nome Curto",
  "shortTag": "2 ou 3 palavras",
  "category": "Utilidades",
  "author": "Davi Ribeiro",
  "status": "Em testes",
  "icon": "assets/icons/slug-do-app.png",
  "packageName": "br.davi.slug",
  "accentColor": "#0B6BD6",
  "developer": "Davi Ribeiro",
  "version": "1.0.0",
  "size": "1,2 MB",
  "platforms": ["Android", "Web"],
  "updatedAt": "2026-12-29",
  "githubRepo": "davissribeiro/slug-do-app",
  "repoUrl": "",
  "apkUrl": "https://github.com/davissribeiro/slug-do-app/releases/download/v1.0.0/SlugDoApp.apk",
  "releasesUrl": "https://github.com/davissribeiro/slug-do-app/releases/tag/v1.0.0",
  "websiteUrl": "https://davissribeiro.github.io/slug-do-app/",
  "note": "",
  "summary": "Frase curta explicando para que serve.",
  "description": "Explicação completa exibida na página de detalhes.",
  "features": [
    "Funcionalidade principal 1",
    "Funcionalidade principal 2"
  ],
  "changelog": [
    "Resumo do que entrou nesta versão"
  ],
  "highlights": [
    { "title": "Destaque 1", "subtitle": "Explicação curta" },
    { "title": "Destaque 2", "subtitle": "Explicação curta" },
    { "title": "Destaque 3", "subtitle": "Explicação curta" }
  ]
}
```

**Valores válidos / convenções:**
- `status` (usado para colorir o selo): `"Estável"`, `"Em testes"` ou `"Em desenvolvimento"`.
- `category` existentes: `"Utilidades"`, `"Produtividade"`, `"Gestão"`, `"Jogos"`, `"Financeiro"` (se criar nova, adicione também no array `"categories"` no topo de `www/apps.json`).
- `githubRepo`: use `"owner/repo"` **somente** para repositórios **públicos** com Releases publicadas (Android ou Web com releases); em projetos só Web sem releases, repositórios privados, ou CLI/Plugin/Estudo, deixe `""` (evita erros `404`/`403` na API pública sem token).
- `apkUrl`, `releasesUrl`, `version`, `size` e `updatedAt` servem como **fallback offline** quando `githubRepo` está preenchido — mantenha-os coerentes com a última release!
- `packageName`: obrigatório apenas para apps Android (sem ele, o HubIA não detecta se o app está instalado nem oferece `Abrir app` / `Atualizar`).
- `repoUrl` / `note`: usados principalmente quando não há APK/site/release.

### 5.3. Manter a documentação sincronizada
- Atualize a tabela de [`PROJETOS.md`](PROJETOS.md) no `davissribeiro/hub-ia` (e, se aplicável, a planilha Google Sheets).
- **Não** é necessário gerar nova versão do APK do HubIA apenas para adicionar/atualizar um item em `www/apps.json` (o app sincroniza catálogo e ícones direto do GitHub). Só gere nova release do HubIA se alterar código Android (`android/`) ou interface (`www/index.html`, `www/app.js`, `www/styles.css`).

---

## 6. Validação final antes de concluir

- [ ] **Android:** `applicationId` estável, `versionCode` incrementado, `versionName` igual à tag semver limpa (`vX.Y.Z` ou `vX.Y`, sem sufixos como `-buildN`).
- [ ] **Android:** Launcher Activity com `android:exported="true"`, `ACTION_MAIN` e `CATEGORY_LAUNCHER`.
- [ ] **Android:** workflow usa `assembleRelease` com os 4 secrets (`ANDROID_KEYSTORE_*`) e falha imediatamente se algum faltar (não depende do fallback *unsigned* local do `build.gradle`); `.jks` nunca commitado no repo.
- [ ] **Android (keystore):** 1 keystore dedicada por app; backup privado salvo no Google Drive em `Projetos / Backup Keystore / <Nome do Projeto> - Backup Keystore` (`.jks` + `credentials.env` + `LEIA-ME.txt`, sem compartilhamento público). Se o Drive não estiver conectado, não apague a cópia da VM antes da confirmação do backup.
- [ ] **Android:** release publicada (não *draft*/*prerelease*) em repo **público** com **1 único `.apk` universal assinado** anexado e assinatura SHA-256 conferida (`keytool -printcert -jarfile`, ou `apksigner verify --print-certs` em APKs apenas v2).
- [ ] **Web:** URL `https://` responde normalmente e funciona bem em tela de celular; `githubRepo` preenchido **só** se houver Releases públicas em repo público (caso contrário, `""`).
- [ ] **Sem APK/site/release (ou repo privado):** `githubRepo` vazio `""`, `repoUrl` e `note` preenchidos.
- [ ] **HubIA:** ícone `www/assets/icons/<id>.png`, entrada validada em `www/apps.json` e linha atualizada em `PROJETOS.md`.
- [ ] **Se mudou assinatura de um app Android existente:** avisar o usuário para desinstalar o APK antigo uma única vez antes de instalar o novo.
