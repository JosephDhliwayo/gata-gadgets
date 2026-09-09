(function () {
  const container = document.getElementById('line-items');
  const template = document.getElementById('line-item-template');
  const addBtn = document.getElementById('add-line-btn');
  const subtotalEl = document.getElementById('subtotal-display');
  const totalEl = document.getElementById('total-display');

  const productsData = JSON.parse(document.getElementById('products-data').textContent);
  const productsByKey = new Map(productsData.map(p => [p.key, p]));

  function money(n) {
    return '$' + (Math.round(n * 100) / 100).toFixed(2);
  }

  function recalc() {
    let subtotal = 0;
    container.querySelectorAll('.line-item-row').forEach((row) => {
      const priceInput = row.querySelector('.price-input');
      const qtyInput = row.querySelector('.qty-input');
      const lineTotalEl = row.querySelector('.line-total');
      const price = parseFloat(priceInput.value);
      const qty = parseInt(qtyInput.value, 10) || 0;
      if (priceInput.disabled || isNaN(price)) {
        lineTotalEl.textContent = '-';
        return;
      }
      const lineTotal = price * qty;
      lineTotalEl.textContent = money(lineTotal);
      subtotal += lineTotal;
    });
    subtotalEl.textContent = money(subtotal);
    totalEl.textContent = money(subtotal);
  }

  function bindProductSearch(row) {
    const searchInput = row.querySelector('.product-search');
    const idInput = row.querySelector('.product-id-input');
    const priceInput = row.querySelector('.price-input');
    const qtyInput = row.querySelector('.qty-input');
    let matchedKey = null;

    function handleSearchInput() {
      const product = productsByKey.get(searchInput.value);
      if (product) {
        if (matchedKey !== product.key) {
          priceInput.value = product.price.toFixed(2);
          matchedKey = product.key;
        }
        idInput.value = product.id;
        priceInput.disabled = false;
      } else {
        matchedKey = null;
        idInput.value = '';
        priceInput.value = '';
        priceInput.disabled = true;
      }
      recalc();
    }

    searchInput.addEventListener('input', handleSearchInput);
    priceInput.addEventListener('input', recalc);
    qtyInput.addEventListener('input', recalc);
  }

  function addRow() {
    const clone = template.content.cloneNode(true);
    container.appendChild(clone);
    const row = container.lastElementChild;
    bindProductSearch(row);
    row.querySelector('.remove-line-btn').addEventListener('click', () => {
      if (container.querySelectorAll('.line-item-row').length > 1) {
        row.remove();
        recalc();
      }
    });
    recalc();
  }

  container.querySelectorAll('.line-item-row').forEach((row) => {
    bindProductSearch(row);
    row.querySelector('.remove-line-btn').addEventListener('click', () => {
      if (container.querySelectorAll('.line-item-row').length > 1) {
        row.remove();
        recalc();
      }
    });
  });

  addBtn.addEventListener('click', addRow);
  recalc();
})();
