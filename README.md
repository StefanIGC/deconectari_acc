# Apă Aproape

Aplicație React + Convex care citește zilnic datele publice despre deconectări și avarii de pe
[acc.md/disconnections](https://acc.md/disconnections), păstrează un istoric normalizat în Convex și
permite localizarea directă a unei adrese pe hartă și verificarea geografică a sistărilor din jur.

## Funcționalități

- sistări planificate și curente, avarii de apeduct și canalizare;
- textul original ACC este păstrat alături de câmpurile normalizate;
- pagina principală afișează prioritar cazurile din ziua curentă și păstrează anunțurile planificate până la data lor;
- cazurile încheiate sunt mutate automat într-o arhivă accesibilă din fila `Istoric`;
- hartă interactivă cu marcaje pe categorii și poziții aproximative semnalizate distinct;
- verificarea geografică a incidentelor pe o rază de 500 m, 1 km, 2 km sau 5 km;
- autocomplete geografic pentru adrese și posibilitatea de a alege manual punctul direct pe hartă;
- după verificarea unei adrese, aplicația deschide automat zona relevantă a hărții;
- sugestiile de adrese provin numai din sistările aflate efectiv în raza selectată, ordonate după distanță;
- coordonatele aproximative sunt grupate pe sector și excluse din calculul razei;
- fiecare adresă ACC nouă sau relocalizată este normalizată cu OpenAI, apoi coordonatele sunt validate prin Nominatim/Overpass și geometria OpenStreetMap;
- utilizatorii autentificați pot salva până la 10 adrese și le pot replasa instant pe hartă;
- comentarii publice pe fiecare caz, cu scriere disponibilă doar utilizatorilor autentificați;
- utilizatorii autentificați pot raporta sistări comunitare, afișate public ca `Neverificate`;
- administratorul poate modifica, verifica sau șterge orice sistare, iar deciziile sunt păstrate după refresh-ul ACC;
- coordonatele incidentelor sunt geocodate o singură dată și păstrate în Convex;
- actualizare automată zilnic la `03:17 UTC` prin Convex cron, cu trei încercări remote și verificare de siguranță la fiecare două ore;
- actualizare manuală disponibilă doar administratorului;
- conturi de utilizator cu parole bcrypt și sesiuni de 30 de zile;
- cont administrator inițial `admin / admin` creat la prima autentificare;
- interfață responsive și mod demonstrativ când Convex nu este încă configurat.

Harta folosește date și tile-uri OpenStreetMap cu atribuirea afișată direct pe hartă. Adresele
introduse de utilizatori sunt folosite numai la momentul verificării și nu sunt salvate de aplicație.
O adresă este păstrată în Convex numai după apăsarea explicită a butonului de salvare.

> `admin / admin` este intenționat doar pentru configurarea inițială. Schimbați parola înainte de a
> distribui public linkul aplicației.

## Dezvoltare locală

```text
npm install
npm run dev
```

Fără `VITE_CONVEX_URL`, interfața pornește cu date demonstrative. Pentru date reale, creați sau
conectați proiectul Convex, apoi rulați `npm run convex:dev`.

## Verificare

```text
npm run check
```

## Variabile de mediu

Convex CLI creează automat `.env.local` cu `CONVEX_DEPLOYMENT` și `VITE_CONVEX_URL` după conectarea
proiectului. Nu salvați fișierele `.env*` în Git.

În deployment-ul Convex trebuie configurată variabila secretă `OPENAI_API_KEY`. Cheia este folosită
numai în acțiunile server-side pentru normalizarea adreselor și nu este trimisă către browser.
