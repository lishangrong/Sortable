import {
	toggleClass,
	getRect,
	index,
	closest,
	on,
	off,
	clone,
	css,
	setRect,
	unsetRect,
	matrix,
	expando,
	matches
} from '../../src/utils.js';

import dispatchEvent from '../../src/EventDispatcher.js';

// Only module-level variable remaining: tracks which sortable owns the current selection
// This is intentionally cross-instance for coordination between sortables
let multiDragSortable;

function MultiDragPlugin() {
	function MultiDrag(sortable) {
		// Initialize per-instance state (was previously module-scoped globals)
		this.multiDragElements = [];
		this.multiDragClones = [];
		this.lastMultiDragSelect = null;
		this.folding = false;
		this.initialFolding = false;
		this._dragStarted = false;
		this.dragEl = null;
		this.clonesFromRect = null;
		this.clonesHidden = false;
		this._longPressSelectPending = false;

		// Bind all private methods
		for (let fn in this) {
			if (fn.charAt(0) === '_' && typeof this[fn] === 'function') {
				this[fn] = this[fn].bind(this);
			}
		}

		if (sortable.options.supportPointer) {
			on(document, 'pointerup', this._deselectMultiDrag);
		} else {
			on(document, 'mouseup', this._deselectMultiDrag);
			on(document, 'touchend', this._deselectMultiDrag);
		}

		on(document, 'keydown', this._checkKeyDown);
		on(document, 'keyup', this._checkKeyUp);

		this.defaults = {
			selectedClass: 'sortable-selected',
			multiDragKey: null,
			multiDragDelay: 0,
			setData(dataTransfer, dragEl) {
				let data = '';
				let md = this.multiDrag;
				if (md && md.multiDragElements.length && multiDragSortable === this) {
					md.multiDragElements.forEach((multiDragElement, i) => {
						data += (!i ? '' : ', ') + multiDragElement.textContent;
					});
				} else {
					data = dragEl.textContent;
				}
				dataTransfer.setData('Text', data);
			}
		};
	}

	MultiDrag.prototype = {
		multiDragKeyDown: false,
		isMultiDrag: false,


		delayStartGlobal({ dragEl: dragged, originalEvent }) {
			this.dragEl = dragged;

			// Detect touch input for long-press-to-select feature
			if (this.options.multiDragDelay > 0) {
				let isTouch = originalEvent && (
					originalEvent.touches ||
					(originalEvent.pointerType && originalEvent.pointerType === 'touch')
				);

				if (isTouch && !this.multiDragElements.includes(dragged)) {
					this._longPressSelectPending = true;
				}
			}
		},

		delayEnded({ evt }) {
			// Long press to select on touch devices
			if (this._longPressSelectPending) {
				this._longPressSelectPending = false;
				let el = this.dragEl,
					sortable = this.sortable,
					options = this.options;

				toggleClass(el, options.selectedClass, !~this.multiDragElements.indexOf(el));
				if (!~this.multiDragElements.indexOf(el)) {
					this.multiDragElements.push(el);
					dispatchEvent({
						sortable,
						rootEl: sortable.el,
						name: 'select',
						targetEl: el,
						originalEvt: evt
					});
					this.lastMultiDragSelect = el;
					multiDragSortable = sortable;
				} else {
					this.multiDragElements.splice(this.multiDragElements.indexOf(el), 1);
					this.lastMultiDragSelect = null;
					dispatchEvent({
						sortable,
						rootEl: sortable.el,
						name: 'deselect',
						targetEl: el,
						originalEvt: evt
					});
				}
				// Cancel the drag — only selection should happen
				evt.cancel();
				return;
			}
			this.isMultiDrag = ~this.multiDragElements.indexOf(this.dragEl);
		},

		setupClone({ sortable, cancel }) {
			if (!this.isMultiDrag) return;
			for (let i = 0; i < this.multiDragElements.length; i++) {
				this.multiDragClones.push(clone(this.multiDragElements[i]));

				this.multiDragClones[i].sortableIndex = this.multiDragElements[i].sortableIndex;

				this.multiDragClones[i].draggable = false;
				this.multiDragClones[i].style['will-change'] = '';

				toggleClass(this.multiDragClones[i], this.options.selectedClass, false);
				this.multiDragElements[i] === this.dragEl && toggleClass(this.multiDragClones[i], this.options.chosenClass, false);
			}

			sortable._hideClone();
			cancel();
		},

		clone({ sortable, rootEl, dispatchSortableEvent, cancel }) {
			if (!this.isMultiDrag) return;
			if (!this.options.removeCloneOnHide) {
				if (this.multiDragElements.length && multiDragSortable === sortable) {
					this._insertClones(true, rootEl);
					dispatchSortableEvent('clone');

					cancel();
				}
			}
		},

		showClone({ cloneNowShown, rootEl, cancel }) {
			if (!this.isMultiDrag) return;
			this._insertClones(false, rootEl);
			this.multiDragClones.forEach(clone => {
				css(clone, 'display', '');
			});

			cloneNowShown();
			this.clonesHidden = false;
			cancel();
		},

		hideClone({ sortable, cloneNowHidden, cancel }) {
			if (!this.isMultiDrag) return;
			this.multiDragClones.forEach(clone => {
				css(clone, 'display', 'none');
				if (this.options.removeCloneOnHide && clone.parentNode) {
					clone.parentNode.removeChild(clone);
				}
			});

			cloneNowHidden();
			this.clonesHidden = true;
			cancel();
		},

		dragStartGlobal({ sortable }) {
			// Only process if this instance is the active multi-drag source
			if (!this.isMultiDrag) return;

			this.multiDragElements.forEach(multiDragElement => {
				multiDragElement.sortableIndex = index(multiDragElement);
			});

			// Sort multi-drag elements
			this.multiDragElements = this.multiDragElements.sort(function(a, b) {
				return a.sortableIndex - b.sortableIndex;
			});
			this._dragStarted = true;
		},

		dragStarted({ sortable }) {
			if (!this.isMultiDrag) return;
			if (this.options.sort) {
				// Capture rects,
				// hide multi drag elements (by positioning them absolute),
				// set multi drag elements rects to dragRect,
				// show multi drag elements,
				// animate to rects,
				// unset rects & remove from DOM

				sortable.captureAnimationState();

				if (this.options.animation) {
					this.multiDragElements.forEach(multiDragElement => {
						if (multiDragElement === this.dragEl) return;
						css(multiDragElement, 'position', 'absolute');
					});

					let dragRect = getRect(this.dragEl, false, true, true);

					this.multiDragElements.forEach(multiDragElement => {
						if (multiDragElement === this.dragEl) return;
						setRect(multiDragElement, dragRect);
					});

					this.folding = true;
					this.initialFolding = true;
				}
			}

			sortable.animateAll(() => {
				this.folding = false;
				this.initialFolding = false;

				if (this.options.animation) {
					this.multiDragElements.forEach(multiDragElement => {
						unsetRect(multiDragElement);
					});
				}

				// Remove all auxiliary multidrag items from el, if sorting enabled
				if (this.options.sort) {
					this._removeElements();
				}
			});
		},

		dragOver({ target, completed, cancel }) {
			if (this.folding && ~this.multiDragElements.indexOf(target)) {
				completed(false);
				cancel();
			}
		},

		revert({ fromSortable, rootEl, sortable, dragRect }) {
			if (this.multiDragElements.length > 1) {
				// Setup unfold animation
				this.multiDragElements.forEach(multiDragElement => {
					sortable.addAnimationState({
						target: multiDragElement,
						rect: this.folding ? getRect(multiDragElement) : dragRect
					});

					unsetRect(multiDragElement);

					multiDragElement.fromRect = dragRect;

					fromSortable.removeAnimationState(multiDragElement);
				});
				this.folding = false;
				this._insertElements(!this.options.removeCloneOnHide, rootEl);
			}
		},

		dragOverCompleted({ sortable, isOwner, insertion, activeSortable, parentEl, putSortable }) {
			let options = this.options;
			if (insertion) {
				// Clones must be hidden before folding animation to capture dragRectAbsolute properly
				if (isOwner) {
					activeSortable._hideClone();
				}

				this.initialFolding = false;
				// If leaving sort:false root, or already folding - Fold to new location
				if (options.animation && this.multiDragElements.length > 1 && (this.folding || !isOwner && !activeSortable.options.sort && !putSortable)) {
					// Fold: Set all multi drag elements's rects to dragEl's rect when multi-drag elements are invisible
					let dragRectAbsolute = getRect(this.dragEl, false, true, true);

					this.multiDragElements.forEach(multiDragElement => {
						if (multiDragElement === this.dragEl) return;
						setRect(multiDragElement, dragRectAbsolute);

						// Move element(s) to end of parentEl so that it does not interfere with multi-drag clones insertion if they are inserted
						// while folding, and so that we can capture them again because old sortable will no longer be fromSortable
						parentEl.appendChild(multiDragElement);
					});

					this.folding = true;
				}

				// Clones must be shown (and check to remove multi drags) after folding when interfering multiDragElements are moved out
				if (!isOwner) {
					// Only remove if not folding (folding will remove them anyways)
					if (!this.folding) {
						this._removeElements();
					}

					if (this.multiDragElements.length > 1) {
						let clonesHiddenBefore = this.clonesHidden;
						activeSortable._showClone(sortable);

						// Unfold animation for clones if showing from hidden
						if (activeSortable.options.animation && !this.clonesHidden && clonesHiddenBefore) {
							this.multiDragClones.forEach(clone => {
								activeSortable.addAnimationState({
									target: clone,
									rect: this.clonesFromRect
								});

								clone.fromRect = this.clonesFromRect;
								clone.thisAnimationDuration = null;
							});
						}
					} else {
						activeSortable._showClone(sortable);
					}
				}
			}
		},

		dragOverAnimationCapture({ dragRect, isOwner, activeSortable }) {
			this.multiDragElements.forEach(multiDragElement => {
				multiDragElement.thisAnimationDuration = null;
			});

			if (activeSortable.options.animation && !isOwner && activeSortable.multiDrag.isMultiDrag) {
				this.clonesFromRect = Object.assign({}, dragRect);
				let dragMatrix = matrix(this.dragEl, true);
				this.clonesFromRect.top -= dragMatrix.f;
				this.clonesFromRect.left -= dragMatrix.e;
			}
		},

		dragOverAnimationComplete() {
			if (this.folding) {
				this.folding = false;
				this._removeElements();
			}
		},

		drop({ originalEvent: evt, rootEl, parentEl, sortable, dispatchSortableEvent, oldIndex, putSortable }) {
			let toSortable = (putSortable || this.sortable);

			if (!evt) return;

			let options = this.options,
				children = parentEl.children;

			// Multi-drag selection
			if (!this._dragStarted) {
				if (options.multiDragKey && !this.multiDragKeyDown) {
					this._deselectMultiDrag();
				}
				this._toggleSelection(this.dragEl, evt, sortable, rootEl, children, toSortable);
			}

			// Multi-drag drop
			if (this._dragStarted && this.isMultiDrag) {
				// Do not "unfold" after around dragEl if reverted
				if ((parentEl[expando].options.sort || parentEl !== rootEl) && this.multiDragElements.length > 1) {
					let dragRect = getRect(this.dragEl),
						multiDragIndex = index(this.dragEl, ':not(.' + this.options.selectedClass + ')');

					if (!this.initialFolding && options.animation) this.dragEl.thisAnimationDuration = null;

					toSortable.captureAnimationState();

					if (!this.initialFolding) {
						if (options.animation) {
							this.dragEl.fromRect = dragRect;
							this.multiDragElements.forEach(multiDragElement => {
								multiDragElement.thisAnimationDuration = null;
								if (multiDragElement !== this.dragEl) {
									let rect = this.folding ? getRect(multiDragElement) : dragRect;
									multiDragElement.fromRect = rect;

									// Prepare unfold animation
									toSortable.addAnimationState({
										target: multiDragElement,
										rect: rect
									});
								}
							});
						}

						// Multi drag elements are not necessarily removed from the DOM on drop, so to reinsert
						// properly they must all be removed
						this._removeElements();

						this.multiDragElements.forEach(multiDragElement => {
							if (children[multiDragIndex]) {
								parentEl.insertBefore(multiDragElement, children[multiDragIndex]);
							} else {
								parentEl.appendChild(multiDragElement);
							}
							multiDragIndex++;
						});

						// If initial folding is done, the elements may have changed position because they are now
						// unfolding around dragEl, even though dragEl may not have his index changed, so update event
						// must be fired here as Sortable will not.
						if (oldIndex === index(this.dragEl)) {
							let update = false;
							this.multiDragElements.forEach(multiDragElement => {
								if (multiDragElement.sortableIndex !== index(multiDragElement)) {
									update = true;
									return;
								}
							});

							if (update) {
								dispatchSortableEvent('update');
							}
						}
					}

					// Must be done after capturing individual rects (scroll bar)
					this.multiDragElements.forEach(multiDragElement => {
						unsetRect(multiDragElement);
					});

					toSortable.animateAll();
				}

				multiDragSortable = toSortable;
			}

			// Remove clones if necessary
			if (rootEl === parentEl || (putSortable && putSortable.lastPutMode !== 'clone')) {
				this.multiDragClones.forEach(clone => {
					clone.parentNode && clone.parentNode.removeChild(clone);
				});
			}
		},

		nullingGlobal() {
			this.isMultiDrag =
			this._dragStarted = false;
			this.multiDragClones.length = 0;
			this._longPressSelectPending = false;
		},

		destroyGlobal() {
			this._deselectMultiDrag();
			off(document, 'pointerup', this._deselectMultiDrag);
			off(document, 'mouseup', this._deselectMultiDrag);
			off(document, 'touchend', this._deselectMultiDrag);

			off(document, 'keydown', this._checkKeyDown);
			off(document, 'keyup', this._checkKeyUp);
		},

		// ── Batch API ──────────────────────────────────────────────

		/**
		 * Select all draggable children in this sortable
		 */
		selectAll() {
			let sortable = this.sortable,
				children = sortable.el.children,
				options = sortable.options;

			for (let i = 0; i < children.length; i++) {
				let child = children[i];
				if (!closest(child, options.draggable, sortable.el, false)) continue;
				if (options.filter && typeof options.filter === 'string' && matches(child, options.filter)) continue;
				if (~this.multiDragElements.indexOf(child)) continue;

				this.multiDragElements.push(child);
				toggleClass(child, options.selectedClass, true);
				dispatchEvent({
					sortable,
					rootEl: sortable.el,
					name: 'select',
					targetEl: child,
					originalEvt: null
				});
			}
			multiDragSortable = sortable;
		},

		/**
		 * Deselect all currently selected elements
		 */
		deselectAll() {
			while (this.multiDragElements.length) {
				let el = this.multiDragElements[0];
				toggleClass(el, this.options.selectedClass, false);
				this.multiDragElements.shift();
				dispatchEvent({
					sortable: this.sortable,
					rootEl: this.sortable.el,
					name: 'deselect',
					targetEl: el,
					originalEvt: null
				});
			}
			if (multiDragSortable === this.sortable) {
				multiDragSortable = null;
			}
		},

		/**
		 * Get a copy of all currently selected elements
		 * @returns {HTMLElement[]}
		 */
		getSelectedItems() {
			return [...this.multiDragElements];
		},

		/**
		 * Check if an element is currently selected
		 * @param  {HTMLElement} el
		 * @returns {Boolean}
		 */
		isSelected(el) {
			return !!~this.multiDragElements.indexOf(el);
		},

		// ── Internal Methods ───────────────────────────────────────

		/**
		 * Toggle selection state of an element, dispatching events.
		 * When called from drop handler (with sortable/rootEl/children/toSortable),
		 * handles SHIFT-range selection.
		 */
		_toggleSelection(el, evt, sortable, rootEl, children, toSortable) {
			let options = this.options;
			toggleClass(el, options.selectedClass, !~this.multiDragElements.indexOf(el));

			if (!~this.multiDragElements.indexOf(el)) {
				this.multiDragElements.push(el);
				dispatchEvent({
					sortable,
					rootEl,
					name: 'select',
					targetEl: el,
					originalEvt: evt
				});

				// Modifier activated, select from last to el (SHIFT-range)
				if (evt && evt.shiftKey && this.lastMultiDragSelect && sortable.el.contains(this.lastMultiDragSelect)) {
					let lastIndex = index(this.lastMultiDragSelect),
						currentIndex = index(el);

					if (~lastIndex && ~currentIndex && lastIndex !== currentIndex) {
						let n, i;
						if (currentIndex > lastIndex) {
							i = lastIndex;
							n = currentIndex;
						} else {
							i = currentIndex;
							n = lastIndex + 1;
						}

						for (; i < n; i++) {
							if (~this.multiDragElements.indexOf(children[i])) continue;
							toggleClass(children[i], options.selectedClass, true);
							this.multiDragElements.push(children[i]);

							dispatchEvent({
								sortable,
								rootEl,
								name: 'select',
								targetEl: children[i],
								originalEvt: evt
							});
						}
					}
				} else {
					this.lastMultiDragSelect = el;
				}

				multiDragSortable = toSortable;
			} else {
				this.multiDragElements.splice(this.multiDragElements.indexOf(el), 1);
				this.lastMultiDragSelect = null;
				dispatchEvent({
					sortable,
					rootEl,
					name: 'deselect',
					targetEl: el,
					originalEvt: evt
				});
			}
		},

		_deselectMultiDrag(evt) {
			if (this._dragStarted) return;

			// Only deselect if target is not item in this sortable
			if (evt && closest(evt.target, this.options.draggable, this.sortable.el, false)) return;

			// Don't deselect if click was on an item in another sortable
			// (each sortable manages its own selection independently)
			if (evt && evt.target) {
				let node = evt.target;
				while (node && node !== document && node !== this.sortable.el) {
					if (node[expando] && node[expando] !== this.sortable) return;
					node = node.parentNode;
				}
			}

			// Only deselect if left click
			if (evt && evt.button !== 0) return;

			while (this.multiDragElements.length) {
				let el = this.multiDragElements[0];
				toggleClass(el, this.options.selectedClass, false);
				this.multiDragElements.shift();
				dispatchEvent({
					sortable: this.sortable,
					rootEl: this.sortable.el,
					name: 'deselect',
					targetEl: el,
					originalEvt: evt
				});
			}
		},

		_checkKeyDown(evt) {
			if (evt.key === this.options.multiDragKey) {
				this.multiDragKeyDown = true;
			}
		},

		_checkKeyUp(evt) {
			if (evt.key === this.options.multiDragKey) {
				this.multiDragKeyDown = false;
			}
		},

		// ── Instance helper methods (were previously free functions) ──

		_insertElements(clonesInserted, rootEl) {
			this.multiDragElements.forEach((multiDragElement, i) => {
				let target = rootEl.children[multiDragElement.sortableIndex + (clonesInserted ? Number(i) : 0)];
				if (target) {
					rootEl.insertBefore(multiDragElement, target);
				} else {
					rootEl.appendChild(multiDragElement);
				}
			});
		},

		_insertClones(elementsInserted, rootEl) {
			this.multiDragClones.forEach((clone, i) => {
				let target = rootEl.children[clone.sortableIndex + (elementsInserted ? Number(i) : 0)];
				if (target) {
					rootEl.insertBefore(clone, target);
				} else {
					rootEl.appendChild(clone);
				}
			});
		},

		_removeElements() {
			this.multiDragElements.forEach(multiDragElement => {
				if (multiDragElement === this.dragEl) return;
				multiDragElement.parentNode && multiDragElement.parentNode.removeChild(multiDragElement);
			});
		}
	};

	return Object.assign(MultiDrag, {
		// Static methods & properties
		pluginName: 'multiDrag',
		utils: {
			/**
			 * Selects the provided multi-drag item
			 * @param  {HTMLElement} el    The element to be selected
			 */
			select(el) {
				let sortable = el.parentNode[expando];
				if (!sortable || !sortable.options.multiDrag) return;
				let md = sortable.multiDrag;
				if (!md || ~md.multiDragElements.indexOf(el)) return;
				// Update multiDragSortable to track which sortable initiated the last selection
				// (used for clone/data handling during drag)
				multiDragSortable = sortable;
				toggleClass(el, sortable.options.selectedClass, true);
				md.multiDragElements.push(el);
				dispatchEvent({
					sortable,
					rootEl: sortable.el,
					name: 'select',
					targetEl: el,
					originalEvt: null
				});
			},
			/**
			 * Deselects the provided multi-drag item
			 * @param  {HTMLElement} el    The element to be deselected
			 */
			deselect(el) {
				let sortable = el.parentNode[expando];
				if (!sortable || !sortable.options.multiDrag) return;
				let md = sortable.multiDrag;
				if (!md) return;
				let idx = md.multiDragElements.indexOf(el);
				if (!~idx) return;
				toggleClass(el, sortable.options.selectedClass, false);
				md.multiDragElements.splice(idx, 1);
				dispatchEvent({
					sortable,
					rootEl: sortable.el,
					name: 'deselect',
					targetEl: el,
					originalEvt: null
				});
			},
			/**
			 * Selects all draggable items in the sortable containing the provided element
			 * @param  {HTMLElement} el    An element within the sortable
			 */
			selectAll(el) {
				let sortable = el[expando] || el.parentNode[expando];
				if (sortable && sortable.multiDrag) sortable.multiDrag.selectAll();
			},
			/**
			 * Deselects all items in the sortable containing the provided element
			 * @param  {HTMLElement} el    An element within the sortable
			 */
			deselectAll(el) {
				let sortable = el[expando] || el.parentNode[expando];
				if (sortable && sortable.multiDrag) sortable.multiDrag.deselectAll();
			},
			/**
			 * Gets all selected items in the sortable containing the provided element
			 * @param  {HTMLElement} el    An element within the sortable
			 * @returns {HTMLElement[]}
			 */
			getSelectedItems(el) {
				let sortable = el[expando] || el.parentNode[expando];
				return sortable && sortable.multiDrag ? sortable.multiDrag.getSelectedItems() : [];
			},
			/**
			 * Checks if the provided element is currently selected
			 * @param  {HTMLElement} el    The element to check
			 * @returns {Boolean}
			 */
			isSelected(el) {
				let sortable = el.parentNode && el.parentNode[expando];
				return sortable && sortable.multiDrag ? sortable.multiDrag.isSelected(el) : false;
			}
		},
		eventProperties() {
			const oldIndicies = [],
				newIndicies = [];

			this.multiDragElements.forEach(multiDragElement => {
				oldIndicies.push({
					multiDragElement,
					index: multiDragElement.sortableIndex
				});

				// multiDragElements will already be sorted if folding
				let newIndex;
				if (this.folding && multiDragElement !== this.dragEl) {
					newIndex = -1;
				} else if (this.folding) {
					newIndex = index(multiDragElement, ':not(.' + this.options.selectedClass + ')');
				} else {
					newIndex = index(multiDragElement);
				}
				newIndicies.push({
					multiDragElement,
					index: newIndex
				});
			});
			return {
				items: [...this.multiDragElements],
				clones: [...this.multiDragClones],
				oldIndicies,
				newIndicies
			};
		},
		optionListeners: {
			multiDragKey(key) {
				key = key.toLowerCase();
				if (key === 'ctrl') {
					key = 'Control';
				} else if (key.length > 1) {
					key = key.charAt(0).toUpperCase() + key.substr(1);
				}
				return key;
			}
		}
	});
}

export default MultiDragPlugin;
