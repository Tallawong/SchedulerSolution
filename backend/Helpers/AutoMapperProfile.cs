using AutoMapper;
using System;
using System.Collections.Generic;
using WebApi.Entities;
using WebApi.Models.Accounts;

namespace WebApi.Helpers
{
    public class AutoMapperProfile : Profile
    {
        // mappings between model and entity objects
        public AutoMapperProfile()
        {
            CreateMap<Account, User>();
            CreateMap<Account, AccountResponse>();

            CreateMap<Account, AuthenticateResponse>();

            CreateMap<Account, MfaResponse>()
                .IncludeBase<Account, AuthenticateResponse>();

            CreateMap<RegisterRequest, Account>()
                .ForMember(dest => dest.UserName, opt => opt.Ignore())
                .AfterMap((src, dest) => dest.UserName = dest.Id);

            CreateMap<CreateRequest, Account>()
                .ForMember(dest => dest.UserName, opt => opt.Ignore())
                .AfterMap((src, dest) => dest.UserName = dest.Id);

            CreateMap<UpdateScheduleRequest, Schedule>();

            CreateMap<UpdateScheduleRequest, SchedulePoolElement>();


            CreateMap<UpdateUserFunctionRequest, AgentTask>();


            CreateMap<AccountRequest, Account>()

            .ForMember(d => d.Schedules, op => op.Ignore())
            .ForMember(d => d.UserFunctions, op => op.Ignore())
            .ForMember(d => d.SpouseAccountId, op => op.Ignore())
            .ForAllMembers(x => x.Condition(
                (src, dest, propSrc, propDst, resolutionContext) =>
                {
                    // ignore null & empty string properties - with exception of PhoneNumber
                    if (propSrc == null && x.DestinationMember.Name != "PhoneNumber") return false;
                    if ((x.DestinationMember.Name != "PhoneNumber") && (propSrc.GetType() == typeof(string)) && string.IsNullOrEmpty((string)propSrc)) return false;

                    // ignore null role
                    if (x.DestinationMember.Name == "Role" && src.Role == null) return false;

                    return true;
                }
            ));
        }
    }

}