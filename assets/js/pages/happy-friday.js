(function(){
    const kEl = document.getElementById('kicker');
    if(!kEl) return;
    'BRHS Yearbook — Happy Friday'.split('').forEach((c,i)=>{
        const s = document.createElement('span');
        s.className = 'ch';
        s.textContent = c === ' ' ? '\u00A0' : c;
        s.style.animationDelay = `${.05 + i * .03}s`;
        kEl.appendChild(s);
    });
})();

const FRIDAY_SETS = [
    { key: 'almost_friday', label: 'Almost Friday', folder: 'almost_friday_2027', prefix: 'af_2027', year: '2026-2027' },
    { key: 'finally_friday', label: 'Finally Friday', folder: 'finally_friday_2027', prefix: 'ff_2027', year: '2026-2027' },
    { key: 'almost_friday', label: 'Almost Friday', folder: 'almost_friday', prefix: 'afr', year: '2025-2026' },
    { key: 'finally_friday', label: 'Finally Friday', folder: 'finally_friday', prefix: 'ff', year: '2025-2026' },
];

// newest season first
const FRIDAY_SEASONS = ['2026-2027', '2025-2026'];

const BASE_PATH = '../assets/images/gallery/';
const MAX_CONSECUTIVE_MISSES = 25;

// keeps the randomized order stable across scrolling, filtering, and
// rerenders within a session; a fresh shuffle is generated once this expires
const GALLERY_ORDER_KEY = 'brhs_friday_gallery_order_2025-2026';
const GALLERY_ORDER_TTL_MS = 30 * 60 * 1000;

async function fetchFridayPhotosFromDB(){
    const byCategory = new Map(FRIDAY_SETS.map(s => [s.key, s]));
    try {
        const { data, error } = await getSupabaseClient()
            .from('happy_friday_photos')
            .select('id, category, image_url, caption, season')
            .order('created_at', { ascending: false });
        if(error) throw error;
        return (data || []).map(row => {
            const set = byCategory.get(row.category);
            if(!set) return null;
            return {
                src: row.image_url,
                set: set.key,
                label: set.label,
                year: row.season || '2025-2026',
                fromDB: true,
            };
        }).filter(Boolean);
    } catch(e){
        console.error('Could not load Happy Friday photos from Supabase', e);
        return [];
    }
}

/* probe a single category's on-disk folder (shared with the dashboard so
   both always agree on what legacy photos exist) */
async function gatherSetPhotos(set){
    const paths = await gatherLegacyFolderPhotos(BASE_PATH, set.folder, set.prefix, MAX_CONSECUTIVE_MISSES);
    return paths.map(src => ({ src, set: set.key, label: set.label, year: set.year }));
}

async function gatherPhotos(){
    const [perSet, dbPhotos, hiddenPaths] = await Promise.all([
        Promise.all(FRIDAY_SETS.map(gatherSetPhotos)),
        fetchFridayPhotosFromDB(),
        fetchHiddenLegacyPaths('friday'),
    ]);

    const photos = perSet.flat().concat(dbPhotos)
        .filter(photo => !hiddenPaths.has(normalizeLegacyPath(photo.src)));

    const photoBySrc = new Map(photos.map(photo => [photo.src, photo]));
    const orderedSrcs = getStableOrderedIds(GALLERY_ORDER_KEY, photos.map(photo => photo.src), GALLERY_ORDER_TTL_MS);

    return orderedSrcs.map(src => photoBySrc.get(src)).filter(Boolean);
}

(function(){
    const collage = document.getElementById('fridayCollage');
    const loading = document.getElementById('fridayLoading');
    const empty = document.getElementById('fridayEmpty');
    const filtersWrap = document.getElementById('fridayFilters');
    if(!collage) return;

    let allItems = [];

    gatherPhotos().then(photos=>{
        if(loading) loading.remove();

        if(!photos.length){
            if(empty) empty.hidden = false;
            return;
        }

        const seasonGrids = new Map();

        FRIDAY_SEASONS.forEach(year=>{
            if(!photos.some(photo => (photo.year || '2025-2026') === year)) return;

            const section = document.createElement('section');
            section.className = 'friday-season';
            section.dataset.year = year;

            const heading = document.createElement('h2');
            heading.className = 'friday-season-heading';
            heading.textContent = `${year.replace('-', '\u2013')} Season`;

            const grid = document.createElement('div');
            grid.className = 'friday-grid';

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
            fig.dataset.set = photo.set;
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

function initFilters(setWrap, collage, items, emptyEl){
    let activeSet = 'all';

    function applyFilters(){
        let visibleCount = 0;

        items.forEach(item=>{
            const match = activeSet === 'all' || item.dataset.set === activeSet;
            item.classList.toggle('is-hidden', !match);
            if(match) visibleCount++;
        });

        collage.querySelectorAll('.friday-season').forEach(section=>{
            section.hidden = !section.querySelector('.collage-item:not(.is-hidden)');
        });

        if(emptyEl) emptyEl.hidden = visibleCount > 0;
    }

    if(!setWrap) return;

    new IntersectionObserver(entries=>{
        entries.forEach(entry=>{
            if(entry.isIntersecting) setWrap.classList.add('in');
        });
    }, { threshold:.2 }).observe(setWrap);

    const buttons = [...setWrap.querySelectorAll('.filter-pill')];
    buttons.forEach(btn=>{
        btn.addEventListener('click', ()=>{
            buttons.forEach(b=>b.classList.remove('is-active'));
            btn.classList.add('is-active');
            activeSet = btn.dataset.filter;
            applyFilters();
        });
    });
}

function initLightbox(items){
    const lightbox = document.getElementById('fridayLightbox');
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