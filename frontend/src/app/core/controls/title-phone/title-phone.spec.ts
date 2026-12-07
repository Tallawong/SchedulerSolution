import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TitlePhone } from './title-phone';

describe('TitlePhone', () => {
  let component: TitlePhone;
  let fixture: ComponentFixture<TitlePhone>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TitlePhone],
    }).compileComponents();

    fixture = TestBed.createComponent(TitlePhone);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('validates and renders title and phone fields', () => {
    expect(component.form.title().invalid()).toBe(true);
    expect(component.form.phone().invalid()).toBe(true);

    component.model.set({ title: 'Ms', phone: '0400 123 456' });
    fixture.detectChanges();

    expect(component.form.title().valid()).toBe(true);
    expect(component.form.phone().valid()).toBe(true);
    expect(fixture.nativeElement.querySelector('input[type="text"]').value).toBe('Ms');
    expect(fixture.nativeElement.querySelector('input[type="tel"]').value).toBe('0400 123 456');
  });
});
