const IMAGENES = {
  plano:    "imagenes/mapa.webp",       // el plano del plantel 
  mascota1: "imagenes/mascota1.webp",   // bienvenida y encabezado del mapa
  mascota2: "imagenes/mascota2.webp",   // tarjeta de ayuda del mapa
};
 
document.querySelectorAll("img[data-imagen]").forEach(img => {
  const ruta = IMAGENES[img.dataset.imagen];
  if (ruta) img.src = ruta;
});