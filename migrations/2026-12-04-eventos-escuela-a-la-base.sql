-- Eventos de la escuela 2026: del código a la base.
--
-- Las jornadas institucionales, los actos escolares, las semanas de proyectos y
-- el receso de invierno estaban escritos en src/lib/mockData.ts, así que el
-- calendario no dejaba editarlos ni borrarlos. Se copian a fno_eventos con los
-- mismos ids y desde ahí se manejan como cualquier otro evento. Los feriados
-- nacionales siguen fijos en el código.
--
-- on conflict: si alguno ya estaba guardado con ese id, no se toca.

insert into fno_eventos (id, titulo, fecha, tipo, descripcion, importante, fijado, destinatarios) values
  ('j1', 'Jornada Institucional', '2026-06-25', 'jornada', 'Jornada institucional obligatoria — Fundación Neuquén Oeste', false, false, '{}'),
  ('j2', 'Jornada Institucional', '2026-08-12', 'jornada', 'Jornada institucional obligatoria — Fundación Neuquén Oeste', false, false, '{}'),
  ('j3', 'Jornada Institucional', '2026-09-17', 'jornada', 'Jornada institucional obligatoria — Fundación Neuquén Oeste', false, false, '{}'),
  ('j4', 'Jornada Institucional', '2026-10-20', 'jornada', 'Jornada institucional obligatoria — Fundación Neuquén Oeste', false, false, '{}'),
  ('j5', 'Jornada Institucional', '2026-11-25', 'jornada', 'Jornada institucional obligatoria — Fundación Neuquén Oeste', false, false, '{}'),
  ('a0', 'Inicio de Clases 2026', '2026-03-02', 'acto', 'Primer día del ciclo lectivo 2026 — Nivel Secundario', false, false, '{}'),
  ('a1', 'Acto Día de la Memoria', '2026-03-24', 'acto', 'Acto por el Día Nacional de la Memoria por la Verdad y la Justicia', false, false, '{}'),
  ('a2', 'Acto Día del Veterano y los Caídos', '2026-04-01', 'acto', 'Acto conmemorativo — Guerra de Malvinas (previo al feriado del 2/4)', false, false, '{}'),
  ('a3', 'Acto Revolución de Mayo', '2026-05-22', 'acto', 'Acto escolar por el 25 de Mayo — Nivel Secundario', false, false, '{}'),
  ('a4', 'Acto Día de la Bandera', '2026-06-19', 'acto', 'Acto en honor al Gral. Belgrano y la Bandera Nacional', false, false, '{}'),
  ('a5', 'Acto Día de la Independencia', '2026-07-08', 'acto', 'Acto escolar por el 9 de Julio — Nivel Secundario', false, false, '{}'),
  ('r1', 'Receso Escolar de Invierno', '2026-07-13', 'receso', 'Inicio del receso invernal. Retorno a clases: lunes 27 de julio', false, false, '{}'),
  ('p1', 'Semana de Proyectos — 1.ª instancia', '2026-04-13', 'proyecto', 'Presentación y evaluación de proyectos interdisciplinarios (13 al 17 de abril)', false, false, '{}'),
  ('p2', 'Semana de Proyectos — 2.ª instancia', '2026-08-18', 'proyecto', 'Presentación y evaluación de proyectos interdisciplinarios (18 al 21 de agosto)', false, false, '{}'),
  ('a6', 'Acto Paso a la Inmortalidad San Martín', '2026-08-14', 'acto', 'Acto en honor al Libertador General San Martín', false, false, '{}'),
  ('a7', 'Acto Día del Maestro', '2026-09-11', 'acto', 'Acto en homenaje a Domingo Faustino Sarmiento', false, false, '{}'),
  ('a8', 'Acto Diversidad Cultural', '2026-10-09', 'acto', 'Acto por el Día del Respeto a la Diversidad Cultural', false, false, '{}'),
  ('a9', 'Acto Soberanía Nacional', '2026-11-19', 'acto', 'Acto por el Día de la Soberanía Nacional', false, false, '{}'),
  ('a10', 'Acto de Colación y Cierre', '2026-12-04', 'acto', 'Acto de cierre del ciclo lectivo y reconocimiento — Nivel Secundario', false, false, '{}')
on conflict (id) do nothing;
