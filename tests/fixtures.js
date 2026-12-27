const { test: base, expect } = require('@playwright/test');
const { createChessServer } = require('../server/server');

const test = base.extend({
    page: async ({ page }, use) => {
        const { server } = createChessServer();
        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        try {
            await page.goto(`http://127.0.0.1:${server.address().port}`);
            await use(page);
        } finally {
            await new Promise(resolve => server.close(resolve));
        }
    },
});

module.exports = { test, expect };
