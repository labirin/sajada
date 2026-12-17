const verses = document.getElementById('quranVerses');
const surahs = {
  18: { name: 'Al-Kahfi', verses: 110 },
  36: { name: 'Yasin', verses: 83 },
};
const requestedSurah = Number(new URLSearchParams(location.search).get('surah'));
const surahNumber = surahs[requestedSurah] ? requestedSurah : 18;
// Keep in sync with QURAN_URLS and QURAN_CACHE in sw.js, which saves both surahs for offline reading.
const QURAN_CACHE = 'sajada-quran-v1';
const surahUrl = `https://api.alquran.cloud/v1/surah/${surahNumber}/editions/quran-uthmani,en.transliteration,id.indonesian`;
const surah = surahs[surahNumber];
document.getElementById('surahPageTitle').textContent = `Baca Surat ${surah.name} — Sajada`;
document.getElementById('surahMeta').textContent = `SURAT KE-${surahNumber} · ${surah.verses} AYAT · MAKKIYAH`;
document.getElementById('surahName').textContent = surah.name;

function isValid(result) {
  return result?.code === 200 && Array.isArray(result.data) && result.data.length >= 3;
}

// Saved copy first (works offline), then the network; a fresh download is saved for next time.
async function fetchSurah() {
  const store = 'caches' in window ? await caches.open(QURAN_CACHE).catch(() => null) : null;
  const saved = await store?.match(surahUrl).catch(() => null);
  if (saved) {
    const result = await saved.json().catch(() => null);
    if (isValid(result)) return result;
  }
  const response = await fetch(surahUrl);
  if (!response.ok) throw new Error('Request failed');
  const copy = response.clone();
  const result = await response.json();
  if (!isValid(result)) throw new Error('Invalid response');
  store?.put(surahUrl, copy).catch(() => {});
  return result;
}

function showError() {
  verses.replaceChildren();
  const message = document.createElement('p');
  message.className = 'reader-error';
  message.textContent = navigator.onLine === false
    ? 'Kamu sedang offline dan surat ini belum tersimpan di perangkat. Buka Sajada sekali saat ada internet, setelah itu Al-Kahfi dan Yasin bisa dibaca tanpa internet.'
    : 'Bacaan belum dapat dimuat. Periksa koneksi internet, lalu coba lagi.';
  const retry = document.createElement('button');
  retry.className = 'reading-button';
  retry.type = 'button';
  retry.textContent = 'Coba lagi';
  retry.addEventListener('click', loadSurah);
  verses.append(message, retry);
}

async function loadSurah() {
  verses.replaceChildren();
  const loading = document.createElement('p');
  loading.className = 'reader-loading';
  loading.textContent = 'Memuat ayat…';
  verses.append(loading);

  try {
    const result = await fetchSurah();

    const arabic = result.data[0].ayahs;
    const transliteration = result.data[1].ayahs;
    const translation = result.data[2].ayahs;
    if (!arabic?.length || arabic.length !== transliteration?.length || arabic.length !== translation?.length) throw new Error('Incomplete response');

    const fragment = document.createDocumentFragment();
    arabic.forEach((ayah, index) => {
      const block = document.createElement('article');
      block.className = 'quran-verse';

      const number = document.createElement('span');
      number.className = 'verse-number';
      number.textContent = String(ayah.numberInSurah);

      const text = document.createElement('p');
      text.className = 'verse-arabic';
      text.lang = 'ar';
      text.dir = 'rtl';
      text.textContent = ayah.text;

      const latin = document.createElement('p');
      latin.className = 'verse-latin';
      latin.lang = 'en-Latn';
      latin.textContent = transliteration[index].text;

      const meaning = document.createElement('p');
      meaning.className = 'verse-translation';
      meaning.textContent = translation[index].text;

      block.append(number, text, latin, meaning);
      fragment.append(block);
    });
    verses.replaceChildren(fragment);
  } catch {
    showError();
  }
}

loadSurah();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
