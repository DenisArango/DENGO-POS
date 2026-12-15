# dengo-admin — consola de clientes

Panel del proveedor para dar de alta y administrar clientes de DENGO POS en el servidor: base de datos, carpeta y `.env`, tablas, administrador, proceso pm2, dominio en Caddy, módulos, IA, FEL (Digifact), suspensión, respaldos, migración de datos y despliegues.

Corre en el mismo servidor que los clientes, escucha solo en `127.0.0.1:4900`, y se entra por túnel SSH.

## Instalación en el servidor (una sola vez)

Los comandos asumen el usuario `deploy` y la raíz `~/dengo` (con `app/`, `clients/` y `backups/`, como hoy).

```bash
# 1. Código y compilación (el repo ya está en ~/dengo/app)
cd ~/dengo/app && git pull
cd dengo-admin && npm install && npm run build

# 2. Carpetas del panel
mkdir -p ~/dengo/admin ~/dengo/caddy ~/dengo/backups

# 3. Su .env (parte de .env.example)
cp ~/dengo/app/dengo-admin/.env.example ~/dengo/admin/.env
chmod 600 ~/dengo/admin/.env
npm run hash-password -- 'una-clave-larga-para-el-panel'   # pega la línea en ADMIN_PASSWORD_HASH
openssl rand -hex 32                                       # pégalo en SESSION_SECRET
nano ~/dengo/admin/.env
```

En el `.env` del panel llena:

| Variable | Qué va |
|---|---|
| `DENGO_ROOT` | `/home/deploy/dengo` |
| `SERVER_IP` | IP pública del servidor (se compara con el DNS de cada dominio) |
| `PG_ADMIN_URL` | El rol del panel, con `CREATEDB` y `CREATEROLE` (no superusuario): `sudo -u postgres psql -c "CREATE ROLE dengo_admin LOGIN PASSWORD '<clave>' CREATEDB CREATEROLE"`. Con él, cada cliente nuevo recibe su propio usuario y su base, como Dayana |
| `DB_HOST` / `DB_PORT` | Dónde se conectan los clientes (normalmente `localhost` y `5432`) |
| `ANTHROPIC_API_KEY` | La clave única de IA |
| `DIGIFACT_USER` / `DIGIFACT_PASSWORD` | Tu usuario de API de Digifact |

```bash
# 4. Caddy: que importe los bloques que escribe el panel (al final del Caddyfile)
echo 'import /home/deploy/dengo/caddy/*.caddy' | sudo tee -a /etc/caddy/Caddyfile
sudo caddy validate --config /etc/caddy/Caddyfile && sudo systemctl reload caddy

# 5. Permiso para validar y recargar Caddy sin contraseña (y nada más)
sudo visudo -f /etc/sudoers.d/dengo-admin
#   deploy ALL=(root) NOPASSWD: /usr/bin/caddy validate --config /etc/caddy/Caddyfile, /usr/bin/systemctl reload caddy

# 6. Arrancarlo
cd ~/dengo/admin
pm2 start ~/dengo/app/dengo-admin/dist/index.js --name dengo-admin --cwd ~/dengo/admin
pm2 save
```

La pantalla **Servidor** del panel revisa cada uno de estos puntos y muestra el comando exacto de lo que falte.

## Entrar

Desde tu computadora:

```bash
ssh -L 4900:127.0.0.1:4900 deploy@<ip-del-servidor>
```

y abre <http://localhost:4900>. Para darle dominio propio más adelante, basta un bloque de Caddy con `reverse_proxy 127.0.0.1:4900`.

## Actualizar el panel

El botón **Desplegar** actualiza a los clientes, no al panel. Para actualizar el panel:

```bash
cd ~/dengo/app/dengo-admin && npm install && npm run build && pm2 restart dengo-admin
```

## Colegios de Nidu

El panel también da de alta y opera los colegios de **Nidu** (la plataforma escolar), en la pantalla **Colegios (Nidu)**. Viven aparte de los clientes de DENGO, en `~/nidu`, y las operaciones de DENGO (desplegar, propagar llaves, métricas y licencias) nunca los tocan:

```
~/nidu/repo/              clon del repositorio de Nidu
~/nidu/releases/<commit>/ una versión compilada por despliegue (se conservan 3 y las que usa algún colegio)
~/nidu/current            → la versión con la que nacen los colegios nuevos
~/nidu/schools/<código>/  .env (0600), colegio.json, files/ y app → la versión que corre ese colegio
~/nidu/backups/           pg_dump y archivos de cada colegio
```

Preparación (una vez; la pantalla **Servidor** revisa cada punto):

1. `sudo corepack enable && corepack prepare pnpm@11.24.0 --activate` (Nidu compila con pnpm).
2. Una llave de despliegue para el repositorio privado: `ssh-keygen -t ed25519 -N '' -f ~/.ssh/nidu_deploy`, la pública en GitHub → nidu → *Deploy keys*, y en `~/.ssh/config` un `Host github.com` con `IdentityFile ~/.ssh/nidu_deploy`.
3. En el `.env` del panel: `NIDU_REPO`, `NIDU_DOMAIN` (por defecto `dengogt.com`) y el correo (`NIDU_SMTP_URL`, `NIDU_MAIL_FROM`). Después `pm2 restart dengo-admin`.
4. DNS: un registro comodín `*.dengogt.com` (tipo A) hacia la IP del servidor. Con él, cada colegio nuevo tiene HTTPS al instante. Un colegio con dominio propio apunta su registro a la misma IP.
5. **Desplegar Nidu** una vez (pantalla Colegios). Después ya se pueden dar de alta colegios.

**Alta:** nombre, código (es el subdominio y la base), dominio propio opcional, colores y dirección. El panel crea la base `nidu_<código>` con dos roles (el dueño, para migraciones, y `_app`, con el que corre la API y que no puede alterar la bitácora), escribe el `.env`, corre `prisma migrate deploy` (nunca `db push`), aplica los permisos, configura el colegio, crea la cuenta de dirección (contraseña temporal que se muestra una sola vez), arranca `nidu-<código>` en pm2, espera `/api/health` y aplica Caddy con los encabezados de seguridad. Si algo falla, se deshace en orden inverso.

**Desplegar Nidu:** trae `origin/main`, lo extrae en `releases/<commit>`, instala y compila una sola vez, y luego mueve **cada colegio por separado**: respaldo, migración como dueño, permisos, enlace `app` a la versión nueva, `pm2 reload` y salud. Si un colegio falla, se queda en su versión anterior (su base y su código siguen coincidiendo) y los demás siguen. Al final, `current` pasa a la versión nueva.

**Por colegio:** reiniciar, respaldar (base y archivos), aplicar el dominio, archivar o reactivar (nada se borra), limpiar las lecturas de más de 2 años de la bitácora y restablecer la app autenticadora de alguien del personal que perdió el teléfono, o darle una contraseña temporal nueva si también la olvidó (también a dirección; se muestra una sola vez).

### Respaldos de los colegios

Cada día a las 2:00 (hora de Guatemala; `NIDU_BACKUP_HOUR`, u `off` para apagarlo) el panel respalda cada colegio activo: base y archivos en `~/nidu/backups`, legibles solo por `deploy`. En el servidor quedan 7 días de diarios y 30 días de los manuales y de despliegue; los respaldos tomados al archivar no se borran. Si un colegio falla, los demás siguen y el trabajo termina fallido con su nombre. La pantalla Colegios muestra el último respaldo y tiene **Respaldar ahora**.

Para que salgan del servidor (lo pide `docs/SECURITY.md` de Nidu), cada archivo se cifra con [age](https://age-encryption.org) y se copia con rclone a `<remoto>/diario/<código>/`; el primero de cada mes, también a `<remoto>/mensual/<código>/`. Afuera quedan 31 días de diarios y 366 de mensuales. Sin la llave y el destino, nada sale y el panel lo advierte. Una sola vez:

1. **En tu computadora, no en el servidor:** `winget install FiloSottile.age`, luego `age-keygen -o nidu-respaldos.key`. Guarda ese archivo en tu gestor de contraseñas y en un segundo lugar: sin él no se puede abrir ningún respaldo. Copia la línea `# public key: age1…`.
2. **Cloudflare R2:** crea el bucket `nidu-respaldos` y un token de API con permiso de lectura y escritura solo para ese bucket.
3. **En el servidor:**

   ```bash
   sudo apt install -y age rclone
   rclone config create r2 s3 provider=Cloudflare access_key_id=<id> secret_access_key=<secreto> endpoint=https://<cuenta>.r2.cloudflarestorage.com no_check_bucket=true
   rclone lsd r2:nidu-respaldos   # debe responder sin error
   ```

4. En el `.env` del panel, `NIDU_BACKUP_AGE_RECIPIENT=age1…` y `NIDU_BACKUP_REMOTE=r2:nidu-respaldos`. Luego `pm2 restart dengo-admin` y **Respaldar ahora** para probarlo.

**Restaurar** (y la prueba mensual): baja el archivo con `rclone copy r2:nidu-respaldos/diario/<código>/<archivo>.age .` y ábrelo en una máquina con la llave: `age -d -i nidu-respaldos.key <archivo>.sql.gz.age | gunzip | psql <base de prueba>`. Los archivos subidos vienen en `…-archivos.tar.gz.age`.

## Lo que hay que saber

- **Variedades Dayana** aparece sola: el panel lee `clients/*/.env`. Su Caddy sigue en el Caddyfile principal (se ve como «Caddy a mano»). Guarda su ficha desde el panel para completarla.
- **El próximo despliegue** se va a detener en `prisma db push` por el índice único nuevo de `SALES.FEL_ACCESS_NUMBER` (lo agrega el commit de FEL). Revisa el log y repite marcando «Aceptar avisos de Prisma»: los respaldos se hacen antes.
- **Suspender** necesita que el backend del cliente ya tenga la versión con `SUSPENDED` en la licencia: despliega primero.
- Nada se borra: archivar detiene procesos y quita el dominio, pero conserva base, carpeta y respaldos.
- Las contraseñas (administrador inicial, empleados migrados) se muestran una sola vez al terminar el trabajo y no se guardan en el log.

## Migración de datos

- **Plantilla DENGO** (se descarga desde el panel): hojas Sucursales, Categorias, Productos, Inventario, Clientes, Proveedores y Empleados, más fotos en un `.zip` nombradas por SKU o código de barras. La definición está en `dengo-backend/scripts/plantilla-spec.ts`, y el importador en `dengo-backend/scripts/import-plantilla.ts`.
- **Loyverse**: los archivos de exportación tal cual, un lote por sucursal.
- **Avances Guatemala** (PHP Point of Sale): el respaldo `.sql` que se descarga en su administración, tal cual, más el código de la sucursal. El panel lo convierte a la plantilla DENGO (`dengo-backend/scripts/phppos.ts`), deja las **notas de migración** para el documento de entrega (qué se corrigió solo y qué debe revisar el cliente) y, después del catálogo, carga el **historial de ventas** (`import-phppos-sales.ts`): con su fecha y su costo, sin caja, sin factura y sin tocar el inventario; las ventas al crédito entran pagadas porque lo pendiente ya llega como saldo migrado. A mano: `scripts/convert-phppos.ts`.
- **Otro sistema**: trae su exportación a una sesión con Claude y se convierte a la plantilla DENGO.

Siempre se revisa primero (dry-run). La importación real hace un respaldo antes y nunca duplica: repetirla solo actualiza las cantidades de inventario.

## Desarrollo local (Windows)

```bash
cd dengo-admin
cp .env.example .env   # ADMIN_MODE=simulate, DENGO_ROOT=./sandbox, APP_DIR=c:/denis/DENGO-POS, PG_* al Postgres local
npm run dev            # API en :4900 y UI en :5190
npm test
```

En modo **simulate**, la base de datos, `prisma db push`, el seed y los importadores corren de verdad contra el Postgres local; pm2, Caddy, sudo, git y npm solo se registran en el log. Hay pruebas de punta a punta en `server/scripts/e2e-*.ts`.
