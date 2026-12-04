/**
 * 글쓰기 시험용 사진(코드로 만든다. 저장소에 큰 그림 파일을 두지 않는다).
 * photo(): 휴대폰 사진처럼 큰 JPEG(가로로 저장 + EXIF 방향 6 = 세로로 보여야 함 + 위치 정보 GPS).
 */
import sharp from 'sharp';

/** 왼쪽 위 1/4 이 빨강, 나머지는 파랑인 그림. 방향이 맞는지 색 위치로 확인한다. */
export async function photo({ width = 4032, height = 3024, orientation = 6 } = {}) {
  const red = await sharp({ create: { width: Math.round(width / 2), height: Math.round(height / 2), channels: 3, background: '#d00000' } }).png().toBuffer();
  return sharp({ create: { width, height, channels: 3, background: '#0030c0' } })
    .composite([{ input: red, left: 0, top: 0 }])
    .jpeg({ quality: 90 })
    .withExif({
      IFD0: { Make: 'FakePhone', Model: 'Test 1' },
      IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '37/1 23/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '126/1 39/1 0/1' },
    })
    .withMetadata({ orientation })
    .toBuffer();
}

export const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

/** 올라간 파일 확인: 크기·형식·메타데이터 유무·왼쪽 위 화소 색(방향 확인). */
export async function inspect(bytes) {
  const md = await sharp(bytes).metadata();
  const { data } = await sharp(bytes).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { format: md.format, width: md.width, height: md.height, bytes: bytes.length, exif: Boolean(md.exif), orientation: md.orientation ?? null, topLeft: [...data.subarray(0, 3)] };
}
