/* Adresses du serveur crottes.fr (même domaine que le site).
   apiUrl : l'analyse IA des photos. statsUrl : le compteur anonyme d'installations.
   Laisser apiUrl vide si le serveur n'est pas déployé : l'appli marche alors avec la clé
   de détermination et garde les photos en attente. */
window.CROTTES_CONFIG = {
  apiUrl: "", statsUrl: "",
  /* Forum de la Crottosphère et compteur : base Supabase gratuite (clé publique, protégée par RLS). */
  supabaseUrl: "https://xofqconypjhtsfrnmkih.supabase.co",
  supabaseKey: "sb_publishable_yq3BqbmWRG-vy3SeiVfKLw_qr5GYoEU",
  ia: true /* IA du Crottoscope via la fonction Supabase identify */
};
