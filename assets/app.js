(function () {
  const input = document.getElementById('q');
  const grid = document.getElementById('grid');
  const chips = document.querySelectorAll('.chip');
  const cards = Array.from(grid.querySelectorAll('.card'));

  const state = { q: '', track: '', category: '' };

  function apply() {
    const q = state.q.trim().toLowerCase();
    let visible = 0;
    for (const card of cards) {
      const matchQ = !q || card.dataset.search.includes(q);
      const matchTrack = !state.track || card.dataset.track === state.track;
      const matchCat = !state.category || card.dataset.category === state.category;
      const show = matchQ && matchTrack && matchCat;
      card.style.display = show ? '' : 'none';
      if (show) visible++;
    }
    let empty = document.getElementById('empty-hint');
    if (visible === 0 && cards.length > 0) {
      if (!empty) {
        empty = document.createElement('div');
        empty.id = 'empty-hint';
        empty.className = 'empty';
        empty.innerHTML = '<h2>未找到匹配作品</h2><p>换个关键词试试？</p>';
        grid.after(empty);
      }
    } else if (empty) {
      empty.remove();
    }
  }

  input.addEventListener('input', (e) => {
    state.q = e.target.value;
    apply();
  });

  chips.forEach((chip) => {
    chip.addEventListener('click', () => {
      const isTrackChip = chip.hasAttribute('data-track');
      const isCatChip = chip.hasAttribute('data-category');

      if (isTrackChip) {
        document.querySelectorAll('.chip[data-track]').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
        state.track = chip.dataset.track;
      }
      if (isCatChip) {
        const already = chip.classList.contains('active');
        document.querySelectorAll('.chip.cat').forEach((c) => c.classList.remove('active'));
        if (!already) {
          chip.classList.add('active');
          state.category = chip.dataset.category;
        } else {
          state.category = '';
        }
      }
      apply();
    });
  });
})();
