import { CrudDataSource } from './crud-data-source';
import { TaxiApiError } from './sdk-error';

class TestSource extends CrudDataSource<{ id: string }> {
  fetcher = jest.fn();

  protected async fetchItems(): Promise<{ id: string }[]> {
    return this.fetcher();
  }
}

describe('CrudDataSource', () => {
  let source: TestSource;

  beforeEach(() => {
    source = new TestSource();
  });

  it('load fills items and clears the error', async () => {
    source.fetcher.mockResolvedValue([{ id: 'a' }]);
    await source.load();

    expect(source.items()).toEqual([{ id: 'a' }]);
    expect(source.loading()).toBe(false);
    expect(source.error()).toBeNull();
  });

  it('load failure keeps the previous rows and exposes the message', async () => {
    source.fetcher.mockResolvedValue([{ id: 'a' }]);
    await source.load();

    source.fetcher.mockRejectedValue(new TaxiApiError('Сервер недоступен'));
    await source.load();

    // Список не искажается: прежние строки остаются, меняется только текст.
    expect(source.items()).toEqual([{ id: 'a' }]);
    expect(source.error()).toBe('Сервер недоступен');
    expect(source.loading()).toBe(false);
  });

  it('write runs the operation and reloads the list (auto-reload)', async () => {
    source.fetcher.mockResolvedValue([{ id: 'a' }]);
    await source.load();

    const operation = jest.fn().mockResolvedValue(undefined);
    await source.write(operation);

    expect(operation).toHaveBeenCalledTimes(1);
    expect(source.fetcher).toHaveBeenCalledTimes(2);
  });

  it('write failure rethrows and does not reload', async () => {
    source.fetcher.mockResolvedValue([{ id: 'a' }]);
    await source.load();

    const failure = new TaxiApiError('Город «Клин» уже существует');
    await expect(source.write(() => Promise.reject(failure))).rejects.toBe(
      failure,
    );
    // После неудачной записи перезагрузки нет — список остаётся прежним.
    expect(source.fetcher).toHaveBeenCalledTimes(1);
    expect(source.error()).toBeNull();
  });
});
