# Gestión Bar — TPV + contabilidad fiscal (España)

Aplicación de gestión para un bar en España que combina operativa de sala (TPV) y
contabilidad, con cumplimiento fiscal español. Stack: **Next.js 15 (App Router) +
TypeScript + PostgreSQL (Prisma) + NextAuth**. Sin tests automatizados (alcance acordado).

## Estado: Fases 0-4 — + personal, turnos, fichajes, comisiones y modelos IRPF/IS

Fase 0 (núcleo fiscal):

- Esquema PostgreSQL del núcleo: usuarios/roles, auditoría append-only, tipos de IVA
  versionados, series de facturación, facturas/tickets con **encadenamiento hash SHA-256**,
  ventas con líneas y pagos multi-método, contabilidad de doble partida, cierres de caja,
  tabla outbox para eventos de dominio, y modelos de inventario/comandas/personal (Fase 2+).
- Emisión de documentos fiscales inmutables: numeración correlativa por serie y año,
  hash encadenado (`previousHash` → `hash`), solo rectificativas (sin edición/borrado),
  evento outbox + auditoría por emisión. Verificación de cadena: `GET /api/fiscal/chain/verify`.
- Venta idempotente (`idempotencyKey` única): venta + pagos + **asiento contable automático**
  (Debe 570/572 → Haber 700/705 + 477 IVA repercutido por tipo) + evento `sale.confirmed`
  en la misma transacción.
- Control del límite de efectivo: se rechaza cualquier pago en efectivo ≥ 1.000 €
  (Ley 7/2012, art. 7, mod. Ley 11/2021) con error `CASH_LIMIT_1000`.
- Cierre de caja (arqueo): descuadre calculado y asiento automático (678/778).
- Auth con NextAuth (credenciales + JWT) y RBAC: `ADMIN`, `MANAGER`, `WAITER`, `ACCOUNTANT`.
- UI mínima: login, panel fiscal (ventas del día + estado de la cadena) y nueva venta.

Fase 1 (TPV y sala):

- **TPV táctil** en `/tpv`: rejilla de productos por categoría, comanda con cantidades,
  botón "Enviar comanda" a barra/cocina y panel de cobro multi-método (efectivo, tarjeta,
  contactless, Bizum, otro) con **división de cuenta** (pago del resto, importe manual,
  dividir entre N). El cobro emite el **ticket fiscal** (serie A, hash encadenado) y lo
  muestra listo para imprimir (estilos `@media print` 80 mm).
- **PWA offline-first**: `manifest.webmanifest` + service worker (`public/sw.js`) que cachea
  el shell de la app; las operaciones del TPV que fallan por red se encolan en IndexedDB
  (`src/lib/tpv-queue.ts`) con clave de idempotencia y se reintentan al reconectar.
  Supuesto: abrir venta y enviar comanda requieren conexión; el cobro sí funciona offline.
- **Mesas** en `/mesas`: estado visual (libre/ocupada), abrir mesa crea venta abierta
  (bloquea la mesa), enlace al TPV de esa venta; al cobrar, la mesa vuelve a libre.
- **KDS** en `/kds`: comandas en tiempo real vía SSE (`GET /api/kds/stream`, refresco 2 s)
  con estados PENDING → PREPARING → READY (`POST` vía server action `setOrderLineStatusAction`).
- **Acceso por PIN** en el TPV: segundo provider de NextAuth (`pin`, 4-6 dígitos); el login
  tiene pestaña email/contraseña o PIN. Seed: admin PIN 1234, camarero PIN 4321.
- Al cobrar (`paySale`) se genera en la misma transacción: pagos, asiento contable, ticket
  fiscal encadenado (vinculado a la venta vía `Invoice.saleId`), evento `sale.confirmed`,
  auditoría y liberación de la mesa.

Fase 2 (inventario y escandallos):

- **Compras a proveedores** (`/compras/nueva`, `POST /api/purchases`): al registrar una factura se crean
  los movimientos de entrada en el kardex (append-only), se actualiza el último coste de cada artículo,
  se recalcula el coste estándar de los productos afectados y se anota el asiento (600 + 472 → 400).
- **Descuento automático de stock**: el consumidor del outbox (`drainOutbox`) procesa `sale.confirmed`,
  expande las recetas de cada línea de venta y genera movimientos OUT con referencia `SALE:<id>:...`
  (idempotente por referencia). Se ejecuta tras cada cobro y vía cron en `POST /api/internal/drain`
  (header `x-internal-secret`).
- **Alertas de stock mínimo**: al cruzar el mínimo se emite `stock.low` y se muestra en `/inventario`
  y en el panel.
- **Escandallos** (`/carta`, `/carta/[id]`): receta por producto (ingrediente + cantidad), coste estándar
  = Σ cantidad × último coste, margen € y % por producto.

Fase 3 (contabilidad y finanzas):

- **Libro diario** `/contabilidad` + `GET /api/accounting/entries`: asientos con partidas, filtro por
  fechas y indicador de asiento cuadrado.
- **Informes en tiempo real** `/informes` + `GET /api/reports/summary`: PyG (ingresos − gastos), IVA
  repercutido/soportado, cash flow (cobros TPV − pagos a proveedores), cobros por método, ventas por
  día y descuadres de los cierres de caja.
- **Modelos fiscales** `/fiscal` + `GET /api/fiscal/model303?year=&quarter=` y `model347?year=`:
  303 con bases y cuotas por tipo (rectificativas en negativo) y 347 con umbral 3.005,06 €.
  Borradores para el asesor; 111/130/202 dependen de nómina (Fase 4).
- **OCR de facturas** `/ocr` + `/api/ocr/parse`, `/api/ocr/drafts`, `/api/ocr/drafts/[id]/approve`:
  parser de texto de factura (NIF, nº, fecha, base, IVA, total, confianza), bandeja de revisión
  (DRAFT) obligatoria antes de contabilizar, detección de duplicados por proveedor+nº, y al aprobar
  se aplican stock + asiento. En Fase 5 se enchufa un proveedor OCR real (Mindee/Textract) para
  PDF/imagen.
- **Conciliación bancaria** `/banca` + `/api/bank/*`: cuentas bancarias, importación CSV
  (fecha;importe;concepto;referencia, idempotente por fingerprint), cruce automático de ingresos con
  cobros no-efectivo del TPV (±2 días, por importe) y de adeudos con pagos a proveedores
  (`POST /api/suppliers/payments`, asiento 400 → 570/572, mismo límite de 1.000 € en efectivo).
  Nota: el parseo de norma 43 nativo queda para Fase 5 con ficheros reales del banco.

Fase 4 (personal):

- `/personal` + `/api/hr/users`: alta de usuarios (email/contraseña + PIN opcional), cambio de rol,
  baja/reactivación y reset de PIN; todo auditado (sin registrar secretos). Solo ADMIN/MANAGER.
- `/turnos` + `/api/hr/shifts`, `/api/hr/clock-out`: fichar entrada/salida (un turno abierto por
  usuario), listado por día con horas netas (descontando descanso).
- `/comisiones` + `GET /api/reports/commissions`: comisión por camarero = % de la categoría aplicado
  sobre la base imponible de sus ventas del período.
- Modelos `/fiscal` ampliados: 130 (20% sobre beneficio neto del trimestre), 202 (pago a cuenta IS
  18% sobre cuota al 25%) y 111 (retenciones; placeholder hasta registrar nómina). Borradores para el asesor.

Pendiente: Fase 5 envío Verifactu/SII/TicketBAI a la AEAT, proveedor OCR externo (PDF/imagen),
PSD2 (Salt Edge/Tink/Yapily) además de CSV, norma 43 nativa, agente de impresión ESC/POS local,
hardening/backups.

## Puesta en marcha

Usa el código de la **rama del PR** (`vibe/fase-0-nucleo-fiscal-1113ce`); el ZIP de `main` solo trae el bootstrap:

```bash
git clone -b vibe/fase-0-nucleo-fiscal-1113ce https://github.com/eltiles/Casa-Claudio.git
cd Casa-Claudio        # entra SIEMPRE en la carpeta del proyecto antes de lanzar comandos
```

PostgreSQL en Debian/Ubuntu (instala servidor+cliente, arranca y crea la BD):

```bash
sudo apt install postgresql postgresql-client
sudo systemctl enable --now postgresql
sudo -u postgres psql -c "ALTER USER postgres PASSWORD 'postgres';"
sudo -u postgres createdb gestion_bar
```

(o con Docker: `docker run -d --name pg -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:16`)

App:

```bash
cp .env.example .env          # DATABASE_URL ya apunta a postgres:postgres@localhost:5432/gestion_bar
npm install
npx prisma migrate deploy     # aplica las 3 migraciones (usa deploy; migrate dev exige shadow DB)
npm run db:seed               # admin@bar.local / admin1234 (PIN 1234), camarero@bar.local (PIN 4321)
npm run dev                   # http://localhost:3000
DATABASE_URL=... ./scripts/backup.sh   # backup en backups/ (retención 7)
```

Notas: `npm audit` puede avisar de vulnerabilidades en herramientas de desarrollo (prisma CLI / postcss);
revísalas con `npm audit fix --force` solo tras probar, en despliegue. La PWA offline solo se activa con
`npm run build && npm start` (o HTTPS), no en `next dev`.

## Máster de rol con IA (Mistral)

Chat en `/master` que actúa como **Máster (director de juego)** de una partida de rol: pega el manual,
las fichas de los personajes y, opcionalmente, una aventura, elige el tono y la personalidad del Máster,
y él guía la partida, gestiona las tiradas según las reglas y mantiene la coherencia narrativa. Llama a la
API de Mistral con el **SDK oficial de TypeScript** (`@mistralai/mistralai`) usando el modelo
**`mistral-small-latest`**. La llamada se hace únicamente desde el servidor (`POST /api/chat`); la clave
`MISTRAL_API_KEY` vive solo en el `.env` del servidor y nunca se envía al navegador.

```bash
npm install               # instala las dependencias, incluido @mistralai/mistralai
cp .env.example .env      # y pon tu MISTRAL_API_KEY en .env (la clave se obtiene en console.mistral.ai)
npm run dev               # abre http://localhost:3000/master (tras login)
```

## Errores habituales al arrancar

| Error | Causa | Solución |
|---|---|---|
| `P1001: Can't reach database server at localhost:5432` | PostgreSQL no está corriendo o la URL es otra | Arranca PostgreSQL (`sudo service postgresql start`, Docker, etc.) y revisa `DATABASE_URL` |
| `P1000: Authentication failed` | Usuario/clave incorrectos en `DATABASE_URL` | Ajusta usuario/clave de tu PostgreSQL local |
| `P1003: Database "gestion_bar" does not exist` | Falta crear la base de datos | `createdb gestion_bar` antes de migrar |
| `P2021: The table ... does not exist` en el seed | No se aplicaron las migraciones | `npx prisma migrate deploy` y luego `npm run db:seed` |
| `MissingSecret` / error de NextAuth al entrar | Falta `AUTH_SECRET` en `.env` | Copia `.env.example` y pon un valor aleatorio largo |
| `MISTRAL_API_KEY_MISSING` al usar `/master` | Falta `MISTRAL_API_KEY` en `.env` | Añádela a `.env` (consola de Mistral) y reinicia `npm run dev` |
| `Port 3000 is already in use` | Otro proceso usa el 3000 | `npm run dev -- -p 3001` |

## API

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/api/sales` | Crea una venta (idempotente por `idempotencyKey`) |
| POST | `/api/fiscal/documents` | Emite ticket/factura (simplificada, completa, rectificativa) |
| GET | `/api/fiscal/documents` | Lista documentos del establecimiento |
| GET | `/api/fiscal/chain/verify` | Verifica la integridad de la cadena hash |
| POST | `/api/cash/close` | Cierre/arqueo de caja del día |
| GET | `/api/kds/stream` | SSE con comandas del día (KDS) |
| GET | `/api/kds/orders` | Comandas del día en JSON |
| POST | `/api/purchases` | Registra compra (stock + asiento) |
| GET | `/api/inventory/stock?low=1` | Stock (solo bajo mínimo con `low=1`) |
| GET | `/api/inventory/movements` | Kardex |
| POST | `/api/inventory/recipe` | Guarda escandallo de un producto |
| POST | `/api/internal/drain` | Procesa el outbox (cron, `x-internal-secret`) |
| GET | `/api/accounting/entries?from=&to=` | Libro diario |
| GET | `/api/reports/summary?from=&to=` | PyG, IVA, cash flow, por día |
| GET | `/api/fiscal/model303?year=&quarter=` / `model347?year=` / `model111|130|202` | Borradores de modelos |
| GET/POST | `/api/hr/shifts`, POST `/api/hr/clock-out` | Fichajes |
| GET/POST | `/api/hr/users`, PATCH `/api/hr/users/[id]` | Gestión de usuarios |
| GET | `/api/reports/commissions?from=&to=` | Comisiones por camarero |
| POST/GET | `/api/ocr/parse`, `/api/ocr/drafts`, `/api/ocr/drafts/[id]/approve` | OCR + revisión |
| GET/POST | `/api/bank/accounts`, `/api/bank/import`, `/api/bank/movements`, `/api/bank/reconcile` | Conciliación |
| GET/POST | `/api/suppliers/payments` | Pagos a proveedores |
| POST | `/api/chat` | Chat con el Máster IA (Mistral `mistral-small-latest`, solo servidor); requiere sesión |

Ejemplo de venta:

```bash
curl -X POST localhost:3000/api/sales -H 'content-type: application/json' -b "<sesión>" -d '{
  "idempotencyKey": "tpv-001",
  "lines": [{ "productId": "<id>", "quantity": 2 }],
  "payments": [{ "method": "CASH", "amount": 5.00 }]
}'
```

## Notas fiscales (a validar con asesor fiscal)

- Tipos de IVA sembrados: 21 % general (bebidas alcohólicas, espectáculos…), 10 % reducido
  (alimentos y bebidas sin alcohol en hostelería), 4 % superreducido, 0 % exento. La
  clasificación producto a producto debe confirmarse con el asesor.
- Los documentos son append-only con hash encadenado (RD 1007/2023, Verifactu-ready); el
  envío efectivo a la AEAT y SII/TicketBAI queda para la Fase 5 según calendario vigente.
- Límite de 1.000 € en efectivo aplicado por operación en el TPV.
- Conservación: 4 años (LGT). Backups cifrados fuera del servidor principal (pendiente Fase 5).

## Supuestos

Un único establecimiento; IVA trimestral (modelo 303); IRPF estimación directa (130);
hosting en la UE; PostgreSQL como única base de datos (ACID para la contabilidad).
