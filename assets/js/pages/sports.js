/* ══ KICKER CHAR STAGGER ══ */
(function(){
    const kEl = document.getElementById('kicker');
    if(!kEl) return;
    'BRHS Yearbook — Sports'.split('').forEach((c,i)=>{
        const s = document.createElement('span');
        s.className = 'ch';
        s.textContent = c === ' ' ? '\u00A0' : c;
        s.style.animationDelay = `${.05 + i * .03}s`;
        kEl.appendChild(s);
    });
})();

/* ══════════════════════════════════════
   SPORTS DATA
   The sport list (and its filter pills) is driven by the "sports" table
   in Supabase so a sport the teacher adds in the dashboard shows up here
   automatically. Sports with a folder/prefix also have their existing
   on-disk photos probed for (legacy layout: ../assets/images/gallery/<folder>/<prefix> (N).jpg);
   sports created purely through the dashboard have no folder and rely
   entirely on uploaded photos.
══════════════════════════════════════ */
const BASE_PATH = '../assets/images/gallery/';

async function fetchSports(){
    try {
        const { data, error } = await getSupabaseClient()
            .from('sports')
            .select('id, name, slug, folder, prefix, display_order')
            .order('display_order', { ascending: true });
        if(error) throw error;
        return withFansSection((data || []).map(row => ({
            id: row.id,
            key: row.slug,
            label: row.name,
            folder: row.folder,
            prefix: row.prefix,
        })));
    } catch(e){
        console.error('Could not load sports list from Supabase', e);
        return withFansSection([]);
    }
}

/* the fans photos live in their own folder but have no row in the sports
   table, so they are added here unless a "fans" sport exists there already */
function withFansSection(sports){
    if(sports.some(s => s.key === 'fans')) return sports;
    return sports.concat({ id: null, key: 'fans', label: 'Fans', folder: 'fans', prefix: 'fans' });
}

async function fetchSportPhotosFromDB(sports){
    const bySlugId = new Map(sports.map(s => [s.id, s]));
    try {
        const { data, error } = await getSupabaseClient()
            .from('sport_photos')
            .select('id, sport_id, image_url, caption, season')
            .order('created_at', { ascending: false });
        if(error) throw error;
        return (data || []).map(row => {
            const sport = bySlugId.get(row.sport_id);
            if(!sport) return null;
            return {
                src: row.image_url,
                sport: sport.key,
                label: sport.label,
                year: row.season || '2025-2026',
                fromDB: true,
            };
        }).filter(Boolean);
    } catch(e){
        console.error('Could not load sport photos from Supabase', e);
        return [];
    }
}

function buildSportFilterPills(sports){
    const wrap = document.getElementById('sportsFilters');
    if(!wrap) return;
    sports.forEach(sport=>{
        const btn = document.createElement('button');
        btn.className = 'filter-pill';
        btn.dataset.filter = sport.key;
        btn.textContent = sport.label;
        wrap.appendChild(btn);
    });
}

// how many consecutive missing numbers before we assume a sport's
// folder has no more photos (handles small numbering gaps gracefully)
const MAX_CONSECUTIVE_MISSES = 15;

// newest season first
const SPORT_SEASONS = ['2026-2027', '2025-2026'];

// extra on-disk photo folders for a sport's newer seasons
const EXTRA_SEASON_FOLDERS = [
    { sportFolder: 'football', folder: 'football_2027', prefix: 'football_2027', year: '2026-2027' },
    { sportFolder: 'men_soccer', folder: 'soccer', prefix: 'soccer_2027', year: '2026-2027' },
    { sportFolder: 'basketball', folder: 'basketball_2027', prefix: 'bs_2027', year: '2026-2027' },
];

// keeps the randomized order stable across scrolling, filtering, and
// rerenders within a session; a fresh shuffle is generated once this expires
const GALLERY_ORDER_KEY = 'brhs_sports_gallery_order_2025-2026';
const GALLERY_ORDER_TTL_MS = 30 * 60 * 1000;

/* probe a single sport's on-disk folder (shared with the dashboard so both
   always agree on what legacy photos exist) */
async function gatherSportPhotos(sport){
    const sources = [{ folder: sport.folder, prefix: sport.prefix, year: '2025-2026' }]
        .concat(EXTRA_SEASON_FOLDERS.filter(extra => extra.sportFolder === sport.folder));

    const lists = await Promise.all(sources.map(async source=>{
        const paths = await gatherLegacyFolderPhotos(BASE_PATH, source.folder, source.prefix, MAX_CONSECUTIVE_MISSES);
        return paths.map(src => ({ src, sport: sport.key, label: sport.label, year: source.year }));
    }));
    return lists.flat();
}

/* probe legacy on-disk photos + fetch dashboard-uploaded photos, drop
   anything an admin has hidden, and return the rest in a session-stable order */
async function gatherPhotos(sports){
    const [perSport, dbPhotos, hiddenPaths] = await Promise.all([
        Promise.all(sports.map(gatherSportPhotos)),
        fetchSportPhotosFromDB(sports),
        fetchHiddenLegacyPaths('sport'),
    ]);

    const photos = perSport.flat().concat(dbPhotos)
        .filter(photo => !hiddenPaths.has(normalizeLegacyPath(photo.src)));

    const photoBySrc = new Map(photos.map(photo => [photo.src, photo]));
    const orderedSrcs = getStableOrderedIds(GALLERY_ORDER_KEY, photos.map(photo => photo.src), GALLERY_ORDER_TTL_MS);

    return orderedSrcs.map(src => photoBySrc.get(src)).filter(Boolean);
}

/* ══ BUILD COLLAGE ══ */
(async function(){
    const collage = document.getElementById('sportsCollage');
    const loading = document.getElementById('sportsLoading');
    const empty = document.getElementById('sportsEmpty');
    const filtersWrap = document.getElementById('sportsFilters');
    if(!collage) return;

    let allItems = [];

    const sports = await fetchSports();
    buildSportFilterPills(sports);

    gatherPhotos(sports).then(photos=>{
        if(loading) loading.remove();

        if(!photos.length){
            if(empty) empty.hidden = false;
            return;
        }

        const seasonGrids = new Map();

        SPORT_SEASONS.forEach(year=>{
            if(!photos.some(photo => (photo.year || '2025-2026') === year)) return;

            const section = document.createElement('section');
            section.className = 'sports-season';
            section.dataset.year = year;

            const heading = document.createElement('h2');
            heading.className = 'sports-season-heading';
            heading.textContent = `${year.replace('-', '\u2013')} Season`;

            const grid = document.createElement('div');
            grid.className = 'sports-grid';

            section.appendChild(heading);
            section.appendChild(grid);
            collage.appendChild(section);
            seasonGrids.set(year, grid);
        });

        photos.forEach((photo, i)=>{
            const grid = seasonGrids.get(photo.year || '2025-2026');
            if(!grid) return;

            const fig = document.createElement('figure');
            fig.className = 'collage-item';
            fig.dataset.sport = photo.sport;
            fig.dataset.year = photo.year || '2025-2026';
            fig.dataset.index = i;
            fig.dataset.revealIndex = i % 8;

            const img = createGalleryImage(photo.src, `${photo.label} photo`);

            const tag = document.createElement('span');
            tag.className = 'collage-tag';
            tag.textContent = photo.label;

            fig.appendChild(img);
            fig.appendChild(tag);
            grid.appendChild(fig);
        });

        allItems = [...collage.querySelectorAll('.collage-item')];

        initReveal(allItems);
        initFilters(filtersWrap, collage, allItems, empty);
        initLightbox(allItems);
    });
})();

/* ══ SCROLL REVEAL ══ */
function initReveal(items){
    const io = new IntersectionObserver(entries=>{
        entries.forEach(entry=>{
            if(!entry.isIntersecting) return;
            const el = entry.target;
            const delay = Number(el.dataset.revealIndex || 0) * 60;
            setTimeout(()=>el.classList.add('in'), delay);
            io.unobserve(el);
        });
    }, { threshold:.05 });

    items.forEach(item=> io.observe(item));
}

/* ══ FILTERS ══ */
function initFilters(sportWrap, collage, items, emptyEl){
    let activeSport = 'all';

    function applyFilters(){
        let visibleCount = 0;

        items.forEach(item=>{
            const match = activeSport === 'all' || item.dataset.sport === activeSport;
            item.classList.toggle('is-hidden', !match);
            if(match) visibleCount++;
        });

        collage.querySelectorAll('.sports-season').forEach(section=>{
            section.hidden = !section.querySelector('.collage-item:not(.is-hidden)');
        });

        if(emptyEl) emptyEl.hidden = visibleCount > 0;
    }

    if(!sportWrap) return;

    // fade in the filter bar on scroll
    new IntersectionObserver(entries=>{
        entries.forEach(entry=>{
            if(entry.isIntersecting) sportWrap.classList.add('in');
        });
    }, { threshold:.2 }).observe(sportWrap);

    const buttons = [...sportWrap.querySelectorAll('.filter-pill')];
    buttons.forEach(btn=>{
        btn.addEventListener('click', ()=>{
            buttons.forEach(b=>b.classList.remove('is-active'));
            btn.classList.add('is-active');
            activeSport = btn.dataset.filter;
            applyFilters();
        });
    });
}

/* ══ LIGHTBOX ══ */
function initLightbox(items){
    const lightbox = document.getElementById('sportsLightbox');
    const backdrop = document.getElementById('lightboxBackdrop');
    const closeBtn = document.getElementById('lightboxClose');
    const prevBtn = document.getElementById('lightboxPrev');
    const nextBtn = document.getElementById('lightboxNext');
    const imgEl = document.getElementById('lightboxImg');
    const captionEl = document.getElementById('lightboxCaption');
    if(!lightbox || !imgEl) return;

    let currentIndex = 0;

    function visibleItems(){
        return items.filter(item => !item.classList.contains('is-hidden'));
    }

    function open(item){
        const visible = visibleItems();
        currentIndex = visible.indexOf(item);
        render(visible);
        lightbox.classList.add('is-open');
        lightbox.setAttribute('aria-hidden','false');
        document.body.style.overflow = 'hidden';
    }

    function close(){
        lightbox.classList.remove('is-open');
        lightbox.setAttribute('aria-hidden','true');
        document.body.style.overflow = '';
    }

    function render(visible){
        const item = visible[currentIndex];
        if(!item) return;
        const img = item.querySelector('img');
        imgEl.src = img.dataset.full || img.src;
        imgEl.alt = img.alt;
        captionEl.textContent = item.querySelector('.collage-tag')?.textContent || '';
    }

    function step(dir){
        const visible = visibleItems();
        if(!visible.length) return;
        currentIndex = (currentIndex + dir + visible.length) % visible.length;
        render(visible);
    }

    items.forEach(item=>{
        item.addEventListener('click', ()=> open(item));
    });

    closeBtn?.addEventListener('click', close);
    backdrop?.addEventListener('click', close);
    prevBtn?.addEventListener('click', ()=> step(-1));
    nextBtn?.addEventListener('click', ()=> step(1));

    document.addEventListener('keydown', e=>{
        if(!lightbox.classList.contains('is-open')) return;
        if(e.key === 'Escape') close();
        if(e.key === 'ArrowLeft') step(-1);
        if(e.key === 'ArrowRight') step(1);
    });

    // swipe left/right to navigate on touch devices
    let touchStartX = null;
    lightbox.addEventListener('touchstart', e=>{
        touchStartX = e.changedTouches[0].clientX;
    }, { passive: true });
    lightbox.addEventListener('touchend', e=>{
        if(touchStartX === null) return;
        const deltaX = e.changedTouches[0].clientX - touchStartX;
        touchStartX = null;
        if(Math.abs(deltaX) < 50) return;
        step(deltaX < 0 ? 1 : -1);
    }, { passive: true });
}