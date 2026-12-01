import Link from 'next/link'

// Antes acá se creaba o recuperaba la contraseña con un link que llegaba por
// mail. Desde que al portal se entra con Google ya no hay contraseña propia, y
// la ruta que validaba esos links se retiró.
//
// La página queda —sólo con este aviso— para quien todavía tenga uno de esos
// mails viejos y toque el botón: en vez de un 404, le dice qué hacer.
export default function ResetPasswordRetirado() {
  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-slate-50 dark:bg-slate-900">
      <div className="text-center max-w-sm">
        <h1 className="text-xl font-semibold text-slate-800 dark:text-slate-100">
          Ahora entrás con Google
        </h1>
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
          El portal ya no usa contraseña propia, así que este enlace no hace falta.
          Entrá con la cuenta de Google del correo que le diste a RRHH.
        </p>
        <Link
          href="/login"
          className="inline-block mt-6 px-4 py-2.5 rounded-lg bg-brand-700 hover:bg-brand-600 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-sm font-medium"
        >
          Ir a iniciar sesión
        </Link>
      </div>
    </div>
  )
}
