# Inventario y ventas

Aplicación web para Android: inventario, ventas, pedidos, gastos, utilidad y códigos de barras. Funciona sin internet y sincroniza entre teléfonos cuando hay red.

## 1. Probarla en tu computadora (5 minutos)

Desde esta carpeta, en una terminal:

    python3 -m http.server 8000        # en Windows: python -m http.server 8000

Abre `http://localhost:8000`. Arranca en **modo de prueba**: los datos quedan solo en ese navegador. No sirve abrir `index.html` con doble clic, porque el navegador bloquea los módulos.

En *Inventario → Completar datos* captura tarifa, existencias, precios, material y horas. En *Ajustes → Probar como vendedora* ves lo que verían las demás personas.

## 2. Conectar la nube (cuentas y varios teléfonos)

Usa Firebase, de Google, en su plan gratuito (Spark). Los nombres de los menús pueden variar un poco.

1. En https://console.firebase.google.com crea un proyecto.
2. **Authentication → Método de acceso**: habilita *Correo electrónico/contraseña*.
3. **Firestore Database → Crear base de datos**: edición Standard, base `(default)`, modo de producción. La ubicación no se puede cambiar después.
4. **Firestore → Reglas**: borra lo que haya, pega el contenido de `firestore.rules` y publica.
5. **Configuración del proyecto → Tus apps → Web (`</>`)**: registra una app y copia el objeto `firebaseConfig`.
6. En `config.js` sustituye `null` por ese objeto. Esos datos identifican al proyecto y no son secretos: lo que protege la información son las reglas del paso 4.

## 3. Publicarla

El teléfono solo permite usar la cámara en una dirección `https`. Una opción es GitHub Pages:

1. Crea un repositorio público y sube **el contenido** de esta carpeta, con `index.html` en la raíz.
2. **Settings → Pages**: publica la rama `main`, carpeta `/ (root)`.
3. En Firebase, **Authentication → Configuración → Dominios autorizados**, agrega `TU_USUARIO.github.io`.

No subas al repositorio respaldos ni archivos CSV o Excel: contienen datos del negocio y de clientes.

## 4. Primera administradora

1. Tu hermana abre la dirección en su teléfono y crea su cuenta. Verá que espera acceso.
2. En la consola, **Firestore → Datos → usuarios → (su registro)**, cambia `rol` de `pendiente` a `admin`. Solo se hace una vez.
3. En la app aparece *Cargar los 20 productos iniciales*. Si ya capturó datos en el modo de prueba, guarda un respaldo allí (*Ajustes*) y cárgalo aquí en lugar de los productos iniciales.
4. Las demás personas crean su cuenta y ella les asigna *Solo ventas* en *Ajustes → Personas*.
5. En Chrome para Android: menú ⋮ → *Agregar a la pantalla principal*.

## 5. Comprobación antes de usarla de verdad

Las reglas de `firestore.rules` no se han ejecutado contra un servidor real. Haz estas pruebas con dos teléfonos:

| Prueba | Resultado esperado |
|---|---|
| Con cuenta *Solo ventas*, vender 1 pieza | La venta aparece en el teléfono de la administradora y el stock baja 1 |
| Lo mismo con 2 productos distintos en una venta | Bajan ambos |
| En modo avión, vender 1 pieza y luego reconectar | Al volver la red dice «Sincronizado» y el stock baja en ambos teléfonos |
| Cuenta recién creada, sin permiso | No ve productos ni ventas |

Si una venta se rechaza, la app muestra un aviso de permisos. No la uses en producción hasta que las cuatro pasen.

## Cómo está organizada

| Archivo | Contenido |
|---|---|
| `calculos.js` | Fórmulas: costo, saldos, utilidad. Funciones puras |
| `datos.js` | Guardado local o en la nube, con la misma interfaz |
| `excel.js` | Arma el archivo `.xlsx` del inventario, sin bibliotecas externas |
| `app.js`, `estilo.css` | Pantallas |
| `sw.js` | Copia de archivos para abrir sin internet |
| `firestore.rules` | Permisos |
| `catalogo.js`, `config.js` | Productos iniciales y configuración |

Está en JavaScript porque es el lenguaje que ejecuta el navegador del teléfono. Para analizar los datos en Python, exporta desde *Ajustes*:

    import pandas as pd
    v = pd.read_csv("ventas-2026-12-26.csv").query("cancelada == 'no'")
    v["costo"] = v.cantidad * (v.costo_material + v.costo_trabajo)

## Definiciones

Para el producto *i* en el instante *t*:

    c_i(t) = m_i(t) + h_i(t) · w(t)

`m` es el material en pesos, `h` las horas y `w` la tarifa por hora. Las tres son funciones escalonadas: conservan su historial. La utilidad de una venta usa los valores vigentes en su fecha, así que cambiar un costo hoy no altera ventas pasadas. Excepción deliberada: si no había costo al vender, se usa el primero que se registre.

- Ingresos `I`: total de ventas no canceladas, ya con descuento, más anticipos retenidos de pedidos cancelados.
- Utilidad bruta: `I − material vendido − trabajo vendido`.
- Utilidad de operación: utilidad bruta − gastos de operación.
- Flujo de efectivo: cobrado − gastos de operación − compras de material.

Un pedido es ingreso al entregarse; sus anticipos cuentan antes solo en el flujo de efectivo. Un pedido no toca el stock, porque la pieza se teje para él.

## Fotos

En *Inventario*, toca un producto y usa *Tomar foto* o *Elegir foto*. Se guardan reducidas en Firestore (colección `fotos`), no en Firebase Storage, y quedan en el teléfono para verse sin internet. El respaldo `.json` las incluye.

## Forma de pago

*Vender → Ventas registradas* muestra si cada venta fue en efectivo, con tarjeta o por transferencia, permite filtrarlas y suma lo vendido hoy con cada forma. Se elige al cobrar. Si un pedido se pagó de varias formas, aparecen todas con su importe.

## Inventario en Excel

*Inventario → Descargar inventario en Excel* genera `inventario-AAAA-MM-DD.xlsx` con nombre, categoría, existencia, precio de venta, costo de material, horas de trabajo y código. Incluye todos los productos del catálogo, aunque haya un filtro en pantalla. Una celda vacía es un dato sin capturar. Solo lo ve quien administra. Es una copia para consulta: cambiarla no modifica la app, y no sustituye al respaldo `.json`.

    import pandas as pd
    inv = pd.read_excel("inventario-2026-12-26.xlsx")     # requiere openpyxl

## Límites conocidos

- La cuota gratuita de Firestore es de 50 000 lecturas y 20 000 escrituras por día. La app de la administradora lee el historial completo al abrirse tras un rato sin uso; con varios miles de ventas convendrá limitarlo a los últimos meses.
- La primera entrada de cada cuenta requiere internet.
- Dos personas sin conexión pueden vender la misma última pieza. El stock queda en −1 y así se detecta.
- Las reglas impiden a una vendedora ver costos, gastos o ventas ajenas, pero no verifican en el servidor que el precio cobrado sea el de lista.
- El sistema es de control interno: no emite facturas ni calcula impuestos.
