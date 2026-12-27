const { test, expect } = require('@playwright/test');
const { createChessServer } = require('../server/server');

let server;

test.beforeAll(async () => {
    ({ server } = createChessServer());
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
});

test.afterAll(async () => {
    await new Promise(resolve => server.close(resolve));
});

test.beforeEach(async ({ page }) => {
    await page.goto(`http://127.0.0.1:${server.address().port}`);
});

async function playE4(page) {
    await page.getByRole('button', { name: /^e2,/ }).click();
    await page.getByRole('button', { name: /^e4,/ }).click();
}

for (const mode of ['Local 2P', 'vs Bot']) {
    test(`${mode}: resignation is final and preserves the moves`, async ({ page }) => {
        await page.getByRole('tab', { name: mode }).click();
        await playE4(page);
        if (mode === 'vs Bot') {
            await expect(page.locator('#moveCountBadge')).toHaveText('2 plies');
        }

        const undo = page.getByRole('button', { name: 'Undo' });
        const history = page.locator('#moveHistoryBody');
        const moves = await history.textContent();
        await expect(undo).toBeEnabled();
        await page.getByRole('button', { name: 'Resign' }).click();
        await expect(undo).toBeDisabled();

        // Exercise the handler even if a click bypasses the disabled button.
        await undo.dispatchEvent('click');
        await expect(page.locator('#statusText')).toHaveText(
            mode === 'Local 2P' ? 'Black resigned — White wins!' : 'White resigned — Black wins!'
        );
        await expect(history).toHaveText(moves);
    });
}

test('a new local game restores normal undo after resignation', async ({ page }) => {
    await playE4(page);
    await page.getByRole('button', { name: 'Resign' }).click();
    await page.getByRole('button', { name: 'New Game' }).click();
    await playE4(page);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('#moveCountBadge')).toHaveText('0 plies');
    await expect(page.locator('#statusText')).toHaveText('White to move');
});
