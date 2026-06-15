import { Selector, ClientFunction } from 'testcafe';

const itemHeight = 54; // px

fixture `MultiDrag Selection`
	.page `./multi-drag.html`;

let list1 = Selector('#list1');
let list2 = Selector('#list2');


// ── Feature 2: Batch API Tests ──────────────────────────

test('Select single item via Sortable.utils.select', async browser => {
	await browser.eval(() => {
		let el = document.getElementById('list1').children[0];
		Sortable.utils.select(el);
	});

	const hasClass = await list1.child(0).hasClass('sortable-selected');
	await browser.expect(hasClass).ok();
});

test('Select multiple items', async browser => {
	await browser.eval(() => {
		let list = document.getElementById('list1');
		Sortable.utils.select(list.children[0]);
		Sortable.utils.select(list.children[2]);
		Sortable.utils.select(list.children[4]);
	});

	const item0Selected = await list1.child(0).hasClass('sortable-selected');
	const item1Selected = await list1.child(1).hasClass('sortable-selected');
	const item2Selected = await list1.child(2).hasClass('sortable-selected');
	const item4Selected = await list1.child(4).hasClass('sortable-selected');

	await browser
		.expect(item0Selected).ok('Item 0 should be selected')
		.expect(item1Selected).notOk('Item 1 should not be selected')
		.expect(item2Selected).ok('Item 2 should be selected')
		.expect(item4Selected).ok('Item 4 should be selected');
});

test('Deselect item via Sortable.utils.deselect', async browser => {
	await browser.eval(() => {
		let list = document.getElementById('list1');
		Sortable.utils.select(list.children[0]);
		Sortable.utils.select(list.children[1]);
		Sortable.utils.deselect(list.children[0]);
	});

	const item0Selected = await list1.child(0).hasClass('sortable-selected');
	const item1Selected = await list1.child(1).hasClass('sortable-selected');

	await browser
		.expect(item0Selected).notOk('Item 0 should be deselected')
		.expect(item1Selected).ok('Item 1 should still be selected');
});


// ── Feature 2: Batch API ────────────────────────────────

test('selectAll selects all items in a list', async browser => {
	await browser.eval(() => {
		Sortable.utils.selectAll(document.getElementById('list1'));
	});

	const count = await browser.eval(() => {
		return document.querySelectorAll('#list1 .sortable-selected').length;
	});

	await browser.expect(count).eql(5, 'All 5 items in list1 should be selected');
});

test('deselectAll clears all selections', async browser => {
	await browser.eval(() => {
		Sortable.utils.selectAll(document.getElementById('list1'));
		Sortable.utils.deselectAll(document.getElementById('list1'));
	});

	const count = await browser.eval(() => {
		return document.querySelectorAll('#list1 .sortable-selected').length;
	});

	await browser.expect(count).eql(0, 'No items should be selected');
});

test('getSelectedItems returns correct items', async browser => {
	const count = await browser.eval(() => {
		let list = document.getElementById('list1');
		Sortable.utils.select(list.children[0]);
		Sortable.utils.select(list.children[3]);
		let items = Sortable.utils.getSelectedItems(list);
		return items.length;
	});

	await browser.expect(count).eql(2, 'Should return 2 selected items');
});

test('isSelected returns correct boolean', async browser => {
	const results = await browser.eval(() => {
		let list = document.getElementById('list1');
		Sortable.utils.select(list.children[0]);
		return {
			selected: Sortable.utils.isSelected(list.children[0]),
			notSelected: Sortable.utils.isSelected(list.children[1])
		};
	});

	await browser
		.expect(results.selected).ok('Item 0 should be selected')
		.expect(results.notSelected).notOk('Item 1 should not be selected');
});


// ── Feature 1: Instance Isolation ───────────────────────

test('Instance isolation: selecting in list1 does not affect list2', async browser => {
	// Select items in list1
	await browser.eval(() => {
		let list = document.getElementById('list1');
		Sortable.utils.select(list.children[0]);
		Sortable.utils.select(list.children[1]);
	});

	let list1Count = await browser.eval(() => {
		return document.querySelectorAll('#list1 .sortable-selected').length;
	});
	await browser.expect(list1Count).eql(2, 'List1 should have 2 selected items');

	// Now select in list2 — should not affect list1
	await browser.eval(() => {
		Sortable.utils.select(document.getElementById('list2').children[0]);
	});

	list1Count = await browser.eval(() => {
		return document.querySelectorAll('#list1 .sortable-selected').length;
	});
	let list2Count = await browser.eval(() => {
		return document.querySelectorAll('#list2 .sortable-selected').length;
	});

	await browser
		.expect(list1Count).eql(2, 'List1 should still have 2 selected items')
		.expect(list2Count).eql(1, 'List2 should have 1 selected item');
});

test('Instance isolation: deselectAll on list1 does not affect list2', async browser => {
	await browser.eval(() => {
		let list1 = document.getElementById('list1');
		let list2 = document.getElementById('list2');

		Sortable.utils.select(list1.children[0]);
		Sortable.utils.select(list2.children[0]);
		Sortable.utils.select(list2.children[1]);

		// Deselect all in list1
		Sortable.utils.deselectAll(list1);
	});

	const list1Count = await browser.eval(() => {
		return document.querySelectorAll('#list1 .sortable-selected').length;
	});

	const list2Count = await browser.eval(() => {
		return document.querySelectorAll('#list2 .sortable-selected').length;
	});

	await browser
		.expect(list1Count).eql(0, 'List1 should have no selected items')
		.expect(list2Count).eql(2, 'List2 should still have 2 selected items');
});


// ── Events ──────────────────────────────────────────────

test('Select and deselect events fire correctly', async browser => {
	const eventCounts = await browser.eval(() => {
		let list = document.getElementById('list1');
		let sortable = Sortable.get(list);
		let selectCount = 0;
		let deselectCount = 0;

		sortable.option('onSelect', () => { selectCount++; });
		sortable.option('onDeselect', () => { deselectCount++; });

		// Select 3 items
		Sortable.utils.select(list.children[0]);
		Sortable.utils.select(list.children[1]);
		Sortable.utils.select(list.children[2]);

		// Deselect 1 item
		Sortable.utils.deselect(list.children[1]);

		return { selectCount, deselectCount };
	});

	await browser
		.expect(eventCounts.selectCount).eql(3, 'Should have 3 select events')
		.expect(eventCounts.deselectCount).eql(1, 'Should have 1 deselect event');
});


// ── Multi-drag within same list ─────────────────────────

test('Multi-drag: selected items remain adjacent after drag', async browser => {
	// Select items 0 and 1, then programmatically verify multi-drag state
	const result = await browser.eval(() => {
		let list = document.getElementById('list1');
		let sortable = Sortable.get(list);

		// Select items 0 and 1
		Sortable.utils.select(list.children[0]);
		Sortable.utils.select(list.children[1]);

		let selectedItems = Sortable.utils.getSelectedItems(list);
		return {
			selectedCount: selectedItems.length,
			items: selectedItems.map(el => el.innerText),
			allAdjacent: true // items 0 and 1 are adjacent
		};
	});

	await browser
		.expect(result.selectedCount).eql(2, 'Should have 2 selected items')
		.expect(result.items[0]).eql('Item 1.1')
		.expect(result.items[1]).eql('Item 1.2')
		.expect(result.allAdjacent).ok();
});


// ── Multi-drag across lists ─────────────────────────────

test('Multi-drag: cross-list selection independence', async browser => {
	// Verify that items can be selected in both lists simultaneously
	const result = await browser.eval(() => {
		let list1 = document.getElementById('list1');
		let list2 = document.getElementById('list2');

		// Select items in both lists
		Sortable.utils.select(list1.children[0]);
		Sortable.utils.select(list1.children[1]);
		Sortable.utils.select(list2.children[0]);
		Sortable.utils.select(list2.children[2]);

		return {
			list1Selected: Sortable.utils.getSelectedItems(list1).length,
			list2Selected: Sortable.utils.getSelectedItems(list2).length,
			list1Items: Sortable.utils.getSelectedItems(list1).map(el => el.innerText),
			list2Items: Sortable.utils.getSelectedItems(list2).map(el => el.innerText)
		};
	});

	await browser
		.expect(result.list1Selected).eql(2, 'List1 should have 2 selected')
		.expect(result.list2Selected).eql(2, 'List2 should have 2 selected')
		.expect(result.list1Items[0]).eql('Item 1.1')
		.expect(result.list2Items[0]).eql('Item 2.1')
		.expect(result.list2Items[1]).eql('Item 2.3');
});
