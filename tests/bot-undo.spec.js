const { test, expect } = require('./fixtures');

async function startBotMatch(page, color) {
    await page.getByRole('tab', { name: 'vs Bot' }).click();
    await page.locator('#aiColorSelect').selectOption(color);
    await page.getByRole('button', { name: 'Start Bot Match' }).click();
}

async function move(page, from, to) {
    for (const square of [from, to]) {
        await page.getByRole('button', { name: new RegExp(`^${square},`) }).click();
    }
}

test('Black cannot undo the opening move made by the bot', async ({ page }) => {
    await startBotMatch(page, 'b');
    await expect(page.locator('#moveCountBadge')).toHaveText('1 ply');
    const undo = page.getByRole('button', { name: 'Undo' });
    await undo.dispatchEvent('click');
    await expect(page.locator('#statusText')).toHaveText('Black to move');
    await expect(undo).toBeDisabled();
    await move(page, 'e7', 'e5');
    await expect(page.locator('#moveCountBadge')).toHaveText('3 plies');
});

test('Black can undo a full turn and play a different reply to the same opening', async ({ page }) => {
    await startBotMatch(page, 'b');
    const history = page.locator('#moveHistoryBody');
    await expect(page.locator('#moveCountBadge')).toHaveText('1 ply');
    const opening = await history.textContent();
    await move(page, 'e7', 'e5');
    await expect(page.locator('#moveCountBadge')).toHaveText('3 plies');

    const undo = page.getByRole('button', { name: 'Undo' });
    await undo.click();
    await expect(history).toHaveText(opening);
    await expect(page.locator('#statusText')).toHaveText('Black to move');
    await expect(undo).toBeDisabled();
    await move(page, 'd7', 'd5');
    await expect(page.locator('#moveCountBadge')).toHaveText('3 plies');
});

test('White can undo the first turn back to the initial position', async ({ page }) => {
    await startBotMatch(page, 'w');
    // Hold the bot's timer so the pending turn can be checked without racing it.
    await page.clock.install({ time: new Date('2025-01-01T00:00:00Z') });
    await page.clock.pauseAt(new Date('2025-01-01T00:01:00Z'));
    await move(page, 'e2', 'e4');
    const undo = page.getByRole('button', { name: 'Undo' });
    await expect(undo).toBeDisabled();
    await page.clock.resume();
    await expect(page.locator('#moveCountBadge')).toHaveText('2 plies');
    await undo.click();
    await expect(page.locator('#moveCountBadge')).toHaveText('0 plies');
    await expect(page.locator('#statusText')).toHaveText('White to move');
    await expect(undo).toBeDisabled();
});
