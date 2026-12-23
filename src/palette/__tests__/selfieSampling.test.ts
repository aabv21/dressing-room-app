import { deletePhoto } from '../../closet/upload/preparePhoto';
import { sampleColors } from '../colorSampling';
import { sampleRects } from '../selfieFrame';
import { captureSuggestions, combineSamples } from '../selfieSampling';

jest.mock('../colorSampling', () => ({ sampleColors: jest.fn() }));
jest.mock('../../closet/upload/preparePhoto', () => ({ deletePhoto: jest.fn() }));

const VIEWFINDER = { width: 300, height: 400 };
const PICTURE = { uri: 'file:///cache/Camera/selfie.jpg', width: 3000, height: 4000 };
const rgb = (red: number, green: number, blue: number) => ({ red, green, blue });
// hair, left eye, right eye, left cheek, right cheek
const WARM_SELFIE = [rgb(25, 25, 25), rgb(70, 50, 40), rgb(70, 50, 40), rgb(233, 190, 160), rgb(233, 190, 160)];

const mockedSampleColors = jest.mocked(sampleColors);
const mockedDeletePhoto = jest.mocked(deletePhoto);

beforeEach(() => {
  jest.clearAllMocks();
});

test('takes the selfie, samples the five regions of the oval, suggests answers and deletes the photo', async () => {
  mockedSampleColors.mockResolvedValue(WARM_SELFIE);

  await expect(captureSuggestions(() => Promise.resolve(PICTURE), VIEWFINDER)).resolves.toEqual({
    veins: 'green',
    jewelry: 'gold',
    hair: 'black',
    eyes: 'dark_brown',
    contrast: 'high',
  });
  expect(mockedSampleColors).toHaveBeenCalledWith(PICTURE.uri, sampleRects(VIEWFINDER, PICTURE));
  expect(mockedDeletePhoto).toHaveBeenCalledTimes(1);
  expect(mockedDeletePhoto).toHaveBeenCalledWith(PICTURE.uri);
});

test('a sampling failure still deletes the photo, and the failure reaches the screen', async () => {
  mockedSampleColors.mockRejectedValue(new Error('Color sampling failed'));

  await expect(captureSuggestions(() => Promise.resolve(PICTURE), VIEWFINDER)).rejects.toThrow('Color sampling failed');
  expect(mockedDeletePhoto).toHaveBeenCalledTimes(1);
  expect(mockedDeletePhoto).toHaveBeenCalledWith(PICTURE.uri);
});

test('a failed capture wrote no photo, so nothing is deleted', async () => {
  await expect(captureSuggestions(() => Promise.reject(new Error('camera busy')), VIEWFINDER)).rejects.toThrow('camera busy');
  expect(mockedSampleColors).not.toHaveBeenCalled();
  expect(mockedDeletePhoto).not.toHaveBeenCalled();
});

describe('combineSamples', () => {
  test('averages the two eyes and the two cheeks', () => {
    expect(combineSamples([rgb(1, 2, 3), rgb(10, 20, 30), rgb(20, 40, 60), rgb(200, 150, 120), rgb(180, 130, 100)])).toEqual({
      hair: rgb(1, 2, 3),
      eyes: rgb(15, 30, 45),
      skin: rgb(190, 140, 110),
    });
  });

  test('one side with no usable pixel leaves the other alone; none leaves null', () => {
    expect(combineSamples([null, null, rgb(20, 40, 60), rgb(200, 150, 120), null])).toEqual({
      hair: null,
      eyes: rgb(20, 40, 60),
      skin: rgb(200, 150, 120),
    });
    expect(combineSamples([null, null, null, null, null])).toEqual({ hair: null, eyes: null, skin: null });
    expect(combineSamples([])).toEqual({ hair: null, eyes: null, skin: null });
  });
});
