import { Component, OnInit } from '@angular/core';
import { AccountService } from '../services';
import { RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-nav-schedule',
  templateUrl: './nav-schedule.component.html',
  styleUrls: ['./nav-schedule.component.less'],
  imports: [RouterOutlet],
})
export class NavScheduleComponent implements OnInit {
  service: AccountService;
  SendingRefresh2Server: string = 'Nothing';
  constructor(s: AccountService) {
    this.service = s;
  }

  ngOnInit(): void {}
  //   public get accountService(): AccountService {
  //     return this.accountService;
  // }
}
