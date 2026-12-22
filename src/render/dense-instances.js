// Simulation indices stay stable; only occupied rendering slots are packed.
export function createDenseInstances(mesh) {
  let capacity = mesh.instanceMatrix.count;
  let logicalToSlot = new Int32Array(capacity).fill(-1);
  let slotToLogical = new Int32Array(capacity).fill(-1);
  let colors = mesh.instanceColor ? mesh.instanceColor.array.slice() : null;
  const matrixRange = { start: 0, count: 0 };
  const colorRange = { start: 0, count: 0 };
  const Attribute = mesh.instanceMatrix.constructor;

  function prepareAttribute(attribute) {
    const onUpload = attribute.onUploadCallback;
    attribute.onUpload(function () {
      attribute.clearUpdateRanges();
      onUpload.call(attribute);
    });
  }

  function changed(attribute, range, start, count) {
    if (attribute.updateRanges.length === 0) {
      range.start = start;
      range.count = count;
      attribute.updateRanges.push(range);
      attribute.needsUpdate = true;
    } else {
      const end = Math.max(range.start + range.count, start + count);
      range.start = Math.min(range.start, start);
      range.count = end - range.start;
    }
  }

  function hasSize(array, offset) {
    return array[offset] !== 0 || array[offset + 1] !== 0 ||
      array[offset + 2] !== 0 || array[offset + 4] !== 0 ||
      array[offset + 5] !== 0 || array[offset + 6] !== 0 ||
      array[offset + 8] !== 0 || array[offset + 9] !== 0 ||
      array[offset + 10] !== 0;
  }

  function checkIndex(index) {
    if (!Number.isInteger(index) || index < 0 || index >= capacity) {
      throw new RangeError(`Instance index ${index} exceeds capacity ${capacity}.`);
    }
  }

  function copyColor(index, slot) {
    if (!colors) return;
    const offset = slot * 3;
    const source = index * 3;
    const array = mesh.instanceColor.array;
    if (array[offset] === colors[source] &&
        array[offset + 1] === colors[source + 1] &&
        array[offset + 2] === colors[source + 2]) return;
    array[offset] = colors[source];
    array[offset + 1] = colors[source + 1];
    array[offset + 2] = colors[source + 2];
    changed(mesh.instanceColor, colorRange, offset, 3);
  }

  let count = 0;
  const matrices = mesh.instanceMatrix.array;
  for (let index = 0; index < mesh.count; index += 1) {
    if (!hasSize(matrices, index * 16)) continue;
    logicalToSlot[index] = count;
    slotToLogical[count] = index;
    matrices.copyWithin(count * 16, index * 16, index * 16 + 16);
    if (colors) {
      for (let component = 0; component < 3; component += 1) {
        mesh.instanceColor.array[count * 3 + component] = colors[index * 3 + component];
      }
    }
    count += 1;
  }
  mesh.count = count;
  prepareAttribute(mesh.instanceMatrix);
  if (mesh.instanceColor) prepareAttribute(mesh.instanceColor);
  if (count > 0) {
    changed(mesh.instanceMatrix, matrixRange, 0, count * 16);
    if (colors) changed(mesh.instanceColor, colorRange, 0, count * 3);
  }

  mesh.setMatrixAt = function (index, matrix) {
    checkIndex(index);
    let slot = logicalToSlot[index];
    const array = this.instanceMatrix.array;
    if (!hasSize(matrix.elements, 0)) {
      if (slot < 0) return;
      const lastSlot = this.count - 1;
      if (slot !== lastSlot) {
        const movedIndex = slotToLogical[lastSlot];
        array.copyWithin(slot * 16, lastSlot * 16, lastSlot * 16 + 16);
        logicalToSlot[movedIndex] = slot;
        slotToLogical[slot] = movedIndex;
        copyColor(movedIndex, slot);
        changed(this.instanceMatrix, matrixRange, slot * 16, 16);
      }
      logicalToSlot[index] = -1;
      slotToLogical[lastSlot] = -1;
      this.count = lastSlot;
      return;
    }
    const added = slot < 0;
    if (added) {
      slot = this.count++;
      logicalToSlot[index] = slot;
      slotToLogical[slot] = index;
      copyColor(index, slot);
    }
    let different = added;
    const offset = slot * 16;
    for (let component = 0; component < 16; component += 1) {
      const value = Math.fround(matrix.elements[component]);
      if (array[offset + component] !== value) {
        array[offset + component] = value;
        different = true;
      }
    }
    if (different) changed(this.instanceMatrix, matrixRange, offset, 16);
  };

  mesh.setColorAt = function (index, color) {
    checkIndex(index);
    if (!colors) {
      colors = new Float32Array(capacity * 3).fill(1);
      this.instanceColor = new Attribute(new Float32Array(capacity * 3).fill(1), 3);
      prepareAttribute(this.instanceColor);
    }
    const offset = index * 3;
    colors[offset] = color.r;
    colors[offset + 1] = color.g;
    colors[offset + 2] = color.b;
    const slot = logicalToSlot[index];
    if (slot >= 0) copyColor(index, slot);
  };

  return {
    resize(nextCapacity) {
      if (nextCapacity <= capacity) return;
      const nextLogicalToSlot = new Int32Array(nextCapacity).fill(-1);
      const nextSlotToLogical = new Int32Array(nextCapacity).fill(-1);
      nextLogicalToSlot.set(logicalToSlot);
      nextSlotToLogical.set(slotToLogical);
      const matrix = new Attribute(new Float32Array(nextCapacity * 16), 16);
      matrix.array.set(mesh.instanceMatrix.array);
      matrix.setUsage(mesh.instanceMatrix.usage);
      let color = null;
      if (colors) {
        const nextColors = new Float32Array(nextCapacity * 3).fill(1);
        nextColors.set(colors);
        colors = nextColors;
        color = new Attribute(new Float32Array(nextCapacity * 3).fill(1), 3);
        color.array.set(mesh.instanceColor.array);
        color.setUsage(mesh.instanceColor.usage);
      }
      // Dispose while the old instance attributes are still attached.
      mesh.dispose();
      mesh.instanceMatrix = matrix;
      mesh.instanceColor = color;
      logicalToSlot = nextLogicalToSlot;
      slotToLogical = nextSlotToLogical;
      capacity = nextCapacity;
      prepareAttribute(matrix);
      if (color) prepareAttribute(color);
      if (mesh.count > 0) {
        changed(matrix, matrixRange, 0, mesh.count * 16);
        if (color) changed(color, colorRange, 0, mesh.count * 3);
      }
    },
  };
}
