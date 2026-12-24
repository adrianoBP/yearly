import { keepLinkedDay, takeLinkedDay } from './linked-day';

describe('linked day', () => {
  const open = (hash: string) => {
    history.replaceState(null, '', `/${hash}`);
    keepLinkedDay();
  };

  it('is taken from the address, once', () => {
    open('#day=2027-01-20');
    expect(location.hash).toBe('');
    // Coming back from Google's sign-in, with its own answer in the address
    open('#state=abc&access_token=x');
    expect(location.hash).toBe('#state=abc&access_token=x');
    expect(takeLinkedDay()).toEqual(new Date(2027, 0, 20));
    expect(takeLinkedDay()).toBeNull();
  });

  it('ignores what is not a date', () => {
    open('#day=2027-02-31');
    expect(takeLinkedDay()).toBeNull();
    open('#day=<b>');
    expect(takeLinkedDay()).toBeNull();
  });
});
