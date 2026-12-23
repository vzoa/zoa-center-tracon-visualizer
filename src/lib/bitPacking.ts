/** Writes unsigned integers of any width up to 31 bits back to back, most significant bit first. */
export interface BitWriter {
  write: (value: number, width: number) => void;
  writeFlag: (value: boolean) => void;
  /** Everything written so far, padded with zero bits to whole bytes, as URL-safe base64. */
  toBase64Url: () => string;
}

/** Reads what a BitWriter wrote. Reading past the end throws. */
export interface BitReader {
  read: (width: number) => number;
  readFlag: () => boolean;
  /** Throws unless only the zero padding of the last byte is left. */
  expectEnd: () => void;
}

/** Bits needed to store any integer from 0 up to and including `max`. */
export const bitWidth = (max: number): number => 32 - Math.clz32(max);

export function createBitWriter(): BitWriter {
  const bytes: number[] = [];
  let length = 0;

  const write = (value: number, width: number) => {
    if (value < 0 || value >= 2 ** width) throw new RangeError(`${value} does not fit in ${width} bits`);
    for (let i = width - 1; i >= 0; i--) {
      if (length % 8 === 0) bytes.push(0);
      bytes[bytes.length - 1] |= ((value >> i) & 1) << (7 - (length % 8));
      length++;
    }
  };

  return {
    write,
    writeFlag: (value) => write(value ? 1 : 0, 1),
    toBase64Url: () =>
      btoa(String.fromCharCode(...bytes))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, ''),
  };
}

/** `bytes` is a binary string (one character per byte), as `atob` returns it. */
export function createBitReader(bytes: string): BitReader {
  const length = bytes.length * 8;
  let position = 0;

  const read = (width: number) => {
    if (position + width > length) throw new RangeError('Unexpected end of data');
    let value = 0;
    for (let i = 0; i < width; i++) {
      value = (value << 1) | ((bytes.charCodeAt(position >> 3) >> (7 - (position % 8))) & 1);
      position++;
    }
    return value;
  };

  return {
    read,
    readFlag: () => read(1) === 1,
    expectEnd: () => {
      const rest = length - position;
      if (rest >= 8 || read(rest) !== 0) throw new RangeError('Unexpected data at the end');
    },
  };
}
