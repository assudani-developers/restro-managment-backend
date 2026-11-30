import { templateName, templateParams, templatePayload, toWhatsappNumber } from './whatsapp';

describe('whatsapp helpers', () => {
  it('adds the Indian country code to a bare mobile number', () => {
    expect(toWhatsappNumber('98765 43210')).toBe('919876543210');
    expect(toWhatsappNumber('09876543210')).toBe('919876543210');
    expect(toWhatsappNumber('+44 7700 900123')).toBe('447700900123');
    expect(toWhatsappNumber('12345')).toBeNull();
    expect(toWhatsappNumber('guest@example.com')).toBeNull();
  });

  it('takes values in the order the template uses them', () => {
    expect(templateParams('Hi {{name}}, {{total}} at {{name}} {{gone}}', { total: 5, name: 'A\nB' })).toEqual(['A B', '5', 'A B', '-']);
  });

  it('builds a template message', () => {
    expect(templateName('BOOKING_CONFIRMED')).toBe('morihix_booking_confirmed');
    expect(templatePayload('919876543210', 'hello_world', 'en_US', [])).not.toHaveProperty('template.components');
  });
});
